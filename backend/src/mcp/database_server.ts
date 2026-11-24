import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  generateOverallAnswer,
  planOverallQuestion,
} from "../services/azure_openai_service.js";
import { runReadOnlyQuery } from "../services/database_service.js";
import { fetchConfiguredWebpage } from "../services/webpage_service.js";
import { normalizeText } from "../utils/text_normalizer.js";
import { maskBankDetails } from "../utils/bank_details.js";

export function createDatabaseMcpServer(): McpServer {
  const server = new McpServer({ name: "postgres-readonly", version: "1.0.0" });

  server.registerTool(
    "ask_database_and_web",
    {
      description: "Answer a question with one overall response using the database (users, transactions, companies), the configured webpage link (rates/payments API), or both depending on what the question asks.",
      inputSchema: z.object({
        question: z.string().min(1).max(1000).describe("The question to answer using database, webpage from link, or both"),
        companyId: z.string().min(1).describe("The selected company's database ID; all database rows must be limited to this company"),
      }),
    },
    async ({ question, companyId }) => {
      const plan = await planOverallQuestion(question.trim());
      if (!plan.relevant || plan.sources.length === 0) {
        return {
          isError: true,
          content: [{ type: "text", text: "Irrelevant question" }],
        };
      }

      let rows: unknown[] | undefined;
      let page: { url: string; title: string; text: string } | undefined;

      const needsDb = plan.sources.includes("database");
      const needsWeb = plan.sources.includes("webpage");

      const tasks: Promise<void>[] = [];

      if (needsDb && plan.sql) {
        const scopedSql = scopeQueryToCompany(plan.sql);
        tasks.push(
          runReadOnlyQuery(scopedSql, [companyId]).then((result) => {
            rows = maskBankDetails(result);
          }),
        );
      }

      if (needsWeb) {
        tasks.push(
          fetchConfiguredWebpage().then((result) => {
            page = result;
          }).catch((fetchError: unknown) => {
            if (!needsDb) {
              const message = fetchError instanceof Error ? fetchError.message : "Could not fetch webpage";
              throw new Error(message);
            }
            console.warn("Webpage fetch failed during dual-source query:", fetchError);
          }),
        );
      }

      try {
        await Promise.all(tasks);
      } catch (taskError) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: taskError instanceof Error ? taskError.message : "Failed to retrieve data.",
          }],
        };
      }

      let answer = "";
      if (needsWeb) {
        try {
          answer = await generateOverallAnswer({
            question: question.trim(),
            sources: plan.sources,
            databaseRows: rows,
            webpage: page,
          });
        } catch (answerError) {
          if (!needsDb) throw answerError;
          console.warn("Could not generate the combined answer; returning database rows:", answerError);
        }
      }

      const normalizedText = normalizeText(answer);

      return {
        content: [{
          type: "text",
          text: JSON.stringify({ answer, normalizedText, webpageUsed: needsWeb, ...(rows ? { databaseRows: rows } : {}) }),
        }],
      };
    },
  );

  return server;
}

function scopeQueryToCompany(sql: string): string {
  const normalized = sql.trim();
  if (!/^SELECT\b/i.test(normalized) || /;|--|\/\*|\b(UNION|WITH)\b/i.test(normalized)) {
    throw new Error("The generated query could not be safely limited to the selected company.");
  }
  const placeholders = [...normalized.matchAll(/\$(\d+)\b/g)];
  const selectedCompanyFilters = [...normalized.matchAll(/\b(?:[a-zA-Z_][\w]*\.)?(?:company_id|default_company_id|id)(?:\s*::\s*text)?\s*=\s*\$1(?:\s*::\s*text)?\b/gi)];
  if (placeholders.some((placeholder) => placeholder[1] !== "1") || selectedCompanyFilters.length !== placeholders.length) {
    throw new Error("The generated query could not be safely limited to the selected company.");
  }

  const nestedStart = normalized.search(/\(\s*SELECT\b/i);
  if (nestedStart >= 0) {
    if (!/\bWHERE\b/i.test(normalized.slice(0, nestedStart))) throw new Error("The generated query could not be safely limited to the selected company.");
    const openParen = normalized.indexOf("(", nestedStart);
    const closeParen = findMatchingParen(normalized, openParen);
    if (closeParen < 0 || /\(\s*SELECT\b/i.test(normalized.slice(closeParen + 1))) throw new Error("The generated query could not be safely limited to the selected company.");

    const nestedSql = normalized.slice(openParen + 1, closeParen).trim();
    const marker = "__COMPANY_SCOPED_SUBQUERY__";
    const outerSql = `${normalized.slice(0, openParen + 1)}${marker}${normalized.slice(closeParen)}`;
    const scopedNestedSql = scopeQueryToCompany(nestedSql);
    return scopeQueryToCompany(outerSql).replace(marker, scopedNestedSql);
  }

  const sourcePattern = /\b(FROM|JOIN)\s+(?:public\.)?(users|transactions|companies|beneficiary_payees|beneficiary_bankdetails)(?:\s+(?:AS\s+)?([a-zA-Z_][\w]*))?/gi;
  const reserved = new Set(["where", "join", "left", "right", "inner", "outer", "full", "cross", "on", "group", "order", "limit", "offset", "having"]);
  const scopes: string[] = [];
  const sourceAliases: string[] = [];
  const sources: Array<{ table: string; alias: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = sourcePattern.exec(normalized)) !== null) {
    const table = match[2].toLowerCase();
    const possibleAlias = match[3]?.toLowerCase();
    const alias = possibleAlias && !reserved.has(possibleAlias) ? match[3] : match[2];
    sourceAliases.push(alias);
    sources.push({ table, alias });
    const column = table === "companies" ? "id" : table === "users" ? "default_company_id" : "company_id";
    // Some deployments store company references as varchar while others use
    // uuid. Comparing their text representations avoids a varchar = uuid error.
    scopes.push(`${alias}.${column}::text = $1::text`);
  }
  if (scopes.length === 0) throw new Error("The generated query could not be safely limited to the selected company.");

  const fromIndex = findTopLevelKeyword(normalized, "FROM");
  if (fromIndex < 0) throw new Error("The generated query could not be safely limited to the selected company.");
  const fromEnd = findTopLevelKeyword(normalized, "WHERE|GROUP\\s+BY|ORDER\\s+BY|HAVING|LIMIT|OFFSET", fromIndex + 4);
  if (normalized.slice(fromIndex, fromEnd < 0 ? normalized.length : fromEnd).includes(",")) {
    throw new Error("The generated query could not be safely limited to the selected company.");
  }

  const primaryAlias = sourceAliases[0];
  let companyTypedSql = normalized;
  for (const companySource of sources.filter((source) => source.table === "companies")) {
    for (const source of sources.filter((item) => item.table !== "companies")) {
      const column = source.table === "users" ? "default_company_id" : "company_id";
      const companyId = `${escapeRegExp(companySource.alias)}\\.id`;
      const rowCompanyId = `${escapeRegExp(source.alias)}\\.${column}`;
      companyTypedSql = companyTypedSql
        .replace(new RegExp(`\\b${rowCompanyId}\\s*=\\s*${companyId}\\b`, "gi"), `${source.alias}.${column}::text = ${companySource.alias}.id::text`)
        .replace(new RegExp(`\\b${companyId}\\s*=\\s*${rowCompanyId}\\b`, "gi"), `${companySource.alias}.id::text = ${source.alias}.${column}::text`);
    }
  }
  for (const bankDetails of sources.filter((source) => source.table === "beneficiary_bankdetails")) {
    for (const payee of sources.filter((source) => source.table === "beneficiary_payees")) {
      const bankPayeeId = `${escapeRegExp(bankDetails.alias)}\\.beneficiary_payee_id`;
      const payeeId = `${escapeRegExp(payee.alias)}\\.id`;
      companyTypedSql = companyTypedSql
        .replace(new RegExp(`\\b${bankPayeeId}\\s*=\\s*${payeeId}\\b`, "gi"), `${bankDetails.alias}.beneficiary_payee_id::text = ${payee.alias}.id::text`)
        .replace(new RegExp(`\\b${payeeId}\\s*=\\s*${bankPayeeId}\\b`, "gi"), `${payee.alias}.id::text = ${bankDetails.alias}.beneficiary_payee_id::text`);
    }
  }
  const uuidColumnNames = [
    "id", "company_id", "user_id", "default_company_id", "beneficiary_id", "beneficiary_payee_id",
    "sender_account_id", "receiver_account_id", "tranx_account_id", "created_by", "updated_by",
  ];
  const uuidColumnPattern = `(?:[a-zA-Z_][\\w]*\\.)?(?:${uuidColumnNames.join("|")})`;
  companyTypedSql = companyTypedSql.replace(
    new RegExp(`\\b(${uuidColumnPattern})\\s+(ILIKE|LIKE)\\b`, "gi"),
    "$1::text $2",
  );
  const qualifiedSql = sourceAliases.length > 1 ? qualifyBareId(companyTypedSql, primaryAlias) : companyTypedSql;
  const qualifiedWhereMatch = /\bWHERE\b/i.exec(qualifiedSql);
  if (qualifiedWhereMatch) {
    const whereStart = qualifiedWhereMatch.index + qualifiedWhereMatch[0].length;
    const tailMatch = /\b(GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT|OFFSET)\b/i.exec(qualifiedSql.slice(whereStart));
    const whereEnd = tailMatch ? whereStart + tailMatch.index : qualifiedSql.length;
    const predicate = qualifiedSql.slice(whereStart, whereEnd).trim();
    return `${qualifiedSql.slice(0, qualifiedWhereMatch.index)}WHERE (${predicate}) AND (${scopes.join(" AND ")}) ${qualifiedSql.slice(whereEnd)}`.trim();
  }

  const qualifiedFromIndex = findTopLevelKeyword(qualifiedSql, "FROM");
  if (qualifiedFromIndex < 0) throw new Error("The generated query could not be safely limited to the selected company.");
  const insertAt = findTopLevelKeyword(qualifiedSql, "GROUP\\s+BY|ORDER\\s+BY|HAVING|LIMIT|OFFSET", qualifiedFromIndex + 4);
  const insertionPoint = insertAt < 0 ? qualifiedSql.length : insertAt;
  return `${qualifiedSql.slice(0, insertionPoint)} WHERE ${scopes.join(" AND ")} ${qualifiedSql.slice(insertionPoint)}`.trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findTopLevelKeyword(sql: string, keywordPattern: string, startAt = 0): number {
  let depth = 0;
  let quote: "'" | '"' | null = null;
  const pattern = new RegExp(`^(?:${keywordPattern})\\b`, "i");
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    if (quote) {
      if (char === quote) {
        if (sql[index + 1] === quote) index += 1;
        else quote = null;
      } else if (char === "\\\\" && quote === "'" && index + 1 < sql.length) index += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === "(") {
      depth += 1;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (index >= startAt && depth === 0) {
      const before = index === 0 ? " " : sql[index - 1];
      const match = sql.slice(index).match(pattern);
      if (match && !/[\w$]/.test(before)) return index;
    }
  }
  return -1;
}

function findMatchingParen(sql: string, openParen: number): number {
  let depth = 0;
  let quote: "'" | '"' | null = null;
  for (let index = openParen; index < sql.length; index += 1) {
    const char = sql[index];
    if (quote) {
      if (char === quote) {
        if (sql[index + 1] === quote) index += 1;
        else quote = null;
      } else if (char === "\\" && quote === "'" && index + 1 < sql.length) index += 1;
      continue;
    }
    if (char === "'" || char === '"') quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")" && --depth === 0) return index;
  }
  return -1;
}

function qualifyBareId(sql: string, alias: string): string {
  let output = "";
  let index = 0;
  let quote: "'" | '"' | null = null;
  while (index < sql.length) {
    const char = sql[index];
    if (quote) {
      output += char;
      if (char === quote) {
        if (sql[index + 1] === quote) output += sql[++index];
        else quote = null;
      } else if (char === "\\" && quote === "'" && index + 1 < sql.length) {
        output += sql[++index];
      }
      index += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      if (char === '"') {
        let end = index + 1;
        let identifier = "";
        while (end < sql.length) {
          if (sql[end] === '"' && sql[end + 1] === '"') {
            identifier += '"';
            end += 2;
          } else if (sql[end] === '"') {
            break;
          } else {
            identifier += sql[end];
            end += 1;
          }
        }
        const previous = output.trimEnd().slice(-1);
        if (identifier.toLowerCase() === "id" && previous !== ".") output += `${alias}.`;
        output += sql.slice(index, Math.min(end + 1, sql.length));
        index = Math.min(end + 1, sql.length);
        continue;
      }
      quote = char;
      output += char;
      index += 1;
      continue;
    }
    const token = sql.slice(index).match(/^[a-zA-Z_][\w$]*/)?.[0];
    if (token) {
      const previous = output.trimEnd().slice(-1);
      const beforeToken = output.trimEnd().match(/([a-zA-Z_][\w$]*)$/)?.[1]?.toLowerCase();
      if (token.toLowerCase() === "id" && previous !== "." && beforeToken !== "as") output += `${alias}.`;
      output += token;
      index += token.length;
      continue;
    }
    output += char;
    index += 1;
  }
  return output;
}
