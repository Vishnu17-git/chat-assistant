import { env } from "../config/env.js";

type TypesenseSynonymItem = {
  root?: string;
  synonyms?: string[];
};

type TypesenseSynonymSet = {
  items?: TypesenseSynonymItem[];
};

let cachedRules: Map<string, string> | undefined;
let cacheExpiresAt = 0;

export async function expandQuestionWithTypesense(question: string): Promise<string> {
  const apiKey = env.typesenseApiKey;
  if (!apiKey) {
    return question;
  }

  try {
    const rules = await getSynonymRules(apiKey);
    if (rules.size === 0) return question;

    const aliases = [...rules.keys()].sort((left, right) => right.length - left.length);
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}_])(${aliases.map(escapeRegExp).join("|")})(?=$|[^\\p{L}\\p{N}_])`,
      "giu",
    );

    return question.replace(pattern, (_match, prefix: string, term: string) => {
      const replacement = rules.get(term.toLocaleLowerCase());
      return `${prefix}${replacement ? preserveCase(term, replacement) : term}`;
    });
  } catch (error) {
    console.warn("Typesense synonym expansion unavailable, using original question:", error instanceof Error ? error.message : error);
    return question;
  }
}

async function getSynonymRules(apiKey: string): Promise<Map<string, string>> {
  if (cachedRules && Date.now() < cacheExpiresAt) return cachedRules;

  const url = `${env.typesenseHost.replace(/\/+$/, "")}/synonym_sets/${encodeURIComponent(env.typesenseSynonymSet)}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "X-TYPESENSE-API-KEY": apiKey },
      signal: AbortSignal.timeout(5000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "connection failed";
    throw new Error(`Typesense synonym lookup failed: ${message}`);
  }

  if (!response.ok) {
    if (response.status === 404) {
      let createResponse: Response;
      try {
        createResponse = await fetch(url, {
          method: "PUT",
          headers: {
            "X-TYPESENSE-API-KEY": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ items: [] }),
          signal: AbortSignal.timeout(5000),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "connection failed";
        throw new Error(`Typesense synonym set creation failed: ${message}`);
      }
      if (!createResponse.ok) {
        throw new Error(`Typesense synonym set creation failed with HTTP ${createResponse.status}.`);
      }

      cachedRules = new Map();
      cacheExpiresAt = Date.now() + 60_000;
      console.info(`Created empty Typesense synonym set '${env.typesenseSynonymSet}'.`);
      return cachedRules;
    }
    throw new Error(
      `Typesense synonym lookup failed with HTTP ${response.status}. Check the server, API key, and synonym set '${env.typesenseSynonymSet}'.`,
    );
  }

  const set = (await response.json()) as TypesenseSynonymSet;
  const rules = new Map<string, string>();

  for (const item of set.items ?? []) {
    const synonyms = (item.synonyms ?? []).map((value) => value.trim()).filter(Boolean);
    const root = item.root?.trim();
    const canonical = root || synonyms.reduce((longest, value) =>
      value.length > longest.length ? value : longest, "");
    if (!canonical) continue;

    for (const term of [...synonyms, ...(root ? [root] : [])]) {
      if (term.toLocaleLowerCase() !== canonical.toLocaleLowerCase()) {
        rules.set(term.toLocaleLowerCase(), canonical);
      }
    }
  }

  cachedRules = rules;
  cacheExpiresAt = Date.now() + 60_000;
  return rules;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function preserveCase(source: string, replacement: string): string {
  if (source === source.toLocaleUpperCase()) return replacement.toLocaleUpperCase();
  if (source[0] === source[0]?.toLocaleUpperCase()) {
    return replacement[0]?.toLocaleUpperCase() + replacement.slice(1);
  }
  return replacement;
}
