import express from "express";
import { Router, type Request, type Response } from "express";
import { randomBytes, randomInt } from "node:crypto";
import { env } from "../config/env.js";
import { askDatabaseAndWebThroughMcp } from "../mcp/mcp_client.js";
import { extractDemoPaymentRequest, extractReceiptDetails } from "../services/azure_openai_service.js";
import { clearSearchHistory, deleteSearchHistoryItem, getSearchHistory, recordCompanyQuery, runReadOnlyQuery, saveBankReceipt, saveSearchHistory, updateSearchHistoryItem } from "../services/database_service.js";
import { maskBankDetails } from "../utils/bank_details.js";

export const queryRouter = Router();

type PendingDemoPayment = {
  companyId: string;
  otp: string;
  amount: string;
  currency: string;
  beneficiaryName: string;
  expiresAt: number;
  failedAttempts: number;
};

const pendingDemoPayments = new Map<string, PendingDemoPayment>();

function isDemoPaymentRequest(question: string): boolean {
  const hasPaymentVerb = /\b(send|transfer|pay|initiate)\b/i.test(question);
  const mentionsPayment = /\b(payment|money|funds|beneficiary|account)\b/i.test(question);
  const includesAmount = /\b\d+(?:[.,]\d{1,2})?\s*(?:[A-Z]{3}|AED|USD|EUR|GBP|INR)?\b/i.test(question);
  return hasPaymentVerb && (mentionsPayment || includesAmount);
}

function isDemoPaymentConfirmation(question: string): boolean {
  return /\b(confirm|verify|approve)\b/i.test(question) && /\b\d{4}\b/.test(question);
}

async function sendDemoPaymentReply(
  response: Response,
  question: string,
  companyId: string,
  answer: string,
  options: {
    historyAnswer?: string;
    paymentFlowId?: string;
    paymentFlowComplete?: boolean;
    demoOtp?: string;
    paymentDetails?: Record<string, unknown>;
  } = {},
): Promise<void> {
  const resultBody = {
    answer,
    normalizedText: answer,
    webpageUsed: false,
    ...(options.paymentFlowId ? { paymentFlowId: options.paymentFlowId } : {}),
    ...(options.paymentFlowComplete ? { paymentFlowComplete: true } : {}),
    ...(options.demoOtp ? { demoOtp: options.demoOtp } : {}),
    ...(options.paymentDetails ? { paymentDetails: options.paymentDetails } : {}),
  };
  try {
    const historyAnswer = options.historyAnswer ?? answer;
    const savedEntry = await saveSearchHistory(question, {
      answer: historyAnswer,
      normalizedText: historyAnswer,
      companyId,
      webpageUsed: false,
    });
    response.json({
      ...resultBody,
      historyEntry: {
        id: savedEntry.id,
        question: savedEntry.question,
        answer: historyAnswer,
        normalizedText: historyAnswer,
        webpageUsed: false,
        createdAt: savedEntry.createdAt,
      },
      historySaved: true,
    });
  } catch (historyError) {
    console.error("Demo payment response could not be saved to history:", historyError);
    response.json({ ...resultBody, historySaved: false });
  }
}

queryRouter.get("/companies", async (_request: Request, response: Response) => {
  try {
    const companies = await runReadOnlyQuery("SELECT id, name FROM companies WHERE name IS NOT NULL ORDER BY name");
    response.json({ companies });
  } catch (error) {
    console.error("Could not search companies:", error);
    response.status(500).json({ error: "Could not load company names from PostgreSQL." });
  }
});

queryRouter.post("/:companyId/bank-receipts", express.raw({ type: "application/pdf", limit: "10mb" }), async (request: Request, response: Response) => {
  const companyId = String(request.params.companyId);
  const fileData = request.body;
  const encodedName = request.header("x-file-name") ?? "bank-receipt.pdf";

  if (!Buffer.isBuffer(fileData) || fileData.length === 0 || fileData.length > 10 * 1024 * 1024) {
    response.status(400).json({ error: "Upload a PDF receipt no larger than 10 MB." });
    return;
  }
  if (fileData.subarray(0, 5).toString("ascii") !== "%PDF-") {
    response.status(400).json({ error: "The uploaded file is not a valid PDF." });
    return;
  }

  let decodedName: string;
  try {
    decodedName = decodeURIComponent(encodedName);
  } catch {
    response.status(400).json({ error: "The receipt file name is invalid." });
    return;
  }
  const fileName = decodedName
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^a-zA-Z0-9._ -]/g, "_")
    .trim()
    .slice(0, 180) || "bank-receipt.pdf";
  if (!fileName.toLowerCase().endsWith(".pdf")) {
    response.status(400).json({ error: "Only PDF receipts are supported." });
    return;
  }

  try {
    const companies = await runReadOnlyQuery("SELECT name FROM companies WHERE id::text = $1::text", [companyId]);
    const companyName = (companies[0] as { name?: string } | undefined)?.name;
    if (!companyName) {
      response.status(404).json({ error: "Company not found." });
      return;
    }

    let ocrResponse: globalThis.Response;
    try {
      ocrResponse = await fetch(env.paddleOcrUrl, {
        method: "POST",
        headers: { "Content-Type": "application/pdf" },
        body: new Uint8Array(fileData),
        signal: AbortSignal.timeout(180_000),
      });
    } catch (error) {
      console.error("PaddleOCR service request failed:", error);
      response.status(503).json({ error: "PaddleOCR is unavailable. Start the OCR service and try again." });
      return;
    }
    const ocrPayload = await ocrResponse.json().catch(() => ({})) as { text?: unknown; detail?: unknown };
    if (!ocrResponse.ok) {
      const detail = typeof ocrPayload.detail === "string" ? ocrPayload.detail : "PaddleOCR could not read this PDF.";
      response.status(ocrResponse.status >= 500 ? 502 : 422).json({ error: detail });
      return;
    }
    const ocrText = typeof ocrPayload.text === "string" ? ocrPayload.text.trim() : "";
    if (!ocrText) {
      response.status(422).json({ error: "PaddleOCR did not return readable text for this PDF." });
      return;
    }
    const details = await extractReceiptDetails(ocrText);
    const receipt = await saveBankReceipt({ companyId, companyName, fileName, fileData });
    response.status(201).json({ uploaded: true, receipt, details });
  } catch (error) {
    console.error("Could not process bank receipt PDF:", error);
    response.status(500).json({ error: error instanceof Error ? error.message : "Could not process the bank receipt." });
  }
});

function formatDatabaseRows(rows: unknown[]): string {
  if (rows.length === 0) return "The query returned no rows.";
  if (rows.every((row) => row && typeof row === "object" && !Array.isArray(row))) {
    const records = rows as Record<string, unknown>[];
    const columns = [...new Set(records.flatMap((row) => Object.keys(row)))];
    const cell = (value: unknown) => String(value ?? "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    return [
      `| ${columns.join(" | ")} |`,
      `| ${columns.map(() => "---").join(" | ")} |`,
      ...records.map((row) => `| ${columns.map((column) => cell(row[column])).join(" | ")} |`),
    ].join("\n");
  }
  return rows.map((row) => typeof row === "string" ? row : JSON.stringify(row)).join("\n");
}

async function companyExists(companyId: string): Promise<boolean> {
  const rows = await runReadOnlyQuery("SELECT id FROM companies WHERE id::text = $1::text", [companyId]);
  return rows.length > 0;
}

queryRouter.get("/history/:companyId", async (request: Request, response: Response) => {
  try {
    const companyId = String(request.params.companyId);
    if (!(await companyExists(companyId))) {
      response.status(404).json({ error: "Company not found." });
      return;
    }
    const savedHistory = await getSearchHistory(20, companyId);
    const history = savedHistory.map((entry) => {
      const rawSavedResponse = Array.isArray(entry.response)
        ? { rows: entry.response }
        : entry.response && typeof entry.response === "object"
          ? entry.response
          : {};
      const savedResponse = maskBankDetails(rawSavedResponse) as Record<string, unknown>;
      const responseFields = savedResponse as Record<string, unknown>;
      const legacyRows = Array.isArray(responseFields.rows) ? responseFields.rows : undefined;
      const savedAnswer = typeof responseFields.answer === "string" && responseFields.answer.trim()
        ? responseFields.answer
        : legacyRows
          ? formatDatabaseRows(legacyRows)
          : typeof responseFields.result === "string"
            ? responseFields.result
            : "";
      return {
        id: entry.id,
        question: entry.question,
        ...savedResponse,
        answer: savedAnswer,
        ...(legacyRows ? { databaseRows: legacyRows } : {}),
        webpageAnswer: typeof responseFields.webpageAnswer === "string"
          ? responseFields.webpageAnswer
          : "",
        normalizedText: typeof responseFields.normalizedText === "string" && responseFields.normalizedText.trim()
          ? responseFields.normalizedText
          : savedAnswer,
        createdAt: entry.createdAt,
      };
    });
    response.json({ history });
  } catch (error) {
    console.error("Could not load query history:", error);
    response.status(500).json({ error: "Could not load search history from PostgreSQL." });
  }
});

queryRouter.put("/history/:companyId/:chatId", async (request: Request, response: Response) => {
  const companyId = String(request.params.companyId);
  const chatId = String(request.params.chatId);
  const question: unknown = request.body?.question;

  if (!/^\d+$/.test(chatId)) {
    response.status(400).json({ error: "Invalid chat ID." });
    return;
  }
  if (typeof question !== "string" || !question.trim() || question.length > 1000) {
    response.status(400).json({ error: "Chat question must contain 1 to 1000 characters." });
    return;
  }

  try {
    const companyRows = await runReadOnlyQuery("SELECT id, name FROM companies WHERE id::text = $1::text", [companyId]);
    if (companyRows.length === 0) {
      response.status(404).json({ error: "Company not found." });
      return;
    }
    const company = companyRows[0] as { id: string; name: string };
    const cleanQuestion = question.trim();
    const scopedQuestion = `Selected company: ${JSON.stringify(company.name)}. User question: ${cleanQuestion}`;
    const { answer, normalizedText, webpageUsed, databaseRows } = await askDatabaseAndWebThroughMcp(scopedQuestion, companyId);
    const responseBody = {
      answer,
      normalizedText,
      webpageUsed,
      companyId,
      ...(databaseRows ? { databaseRows, webpageAnswer: answer } : {}),
    };
    const updated = await updateSearchHistoryItem(chatId, companyId, cleanQuestion, responseBody);
    if (!updated) {
      response.status(404).json({ error: "Chat not found." });
      return;
    }
    try {
      await recordCompanyQuery(companyId, cleanQuestion);
    } catch (trackingError) {
      console.error("Edited company query could not be recorded in chat_assist:", trackingError);
    }
    response.json({
      historyEntry: {
        id: updated.id,
        question: updated.question,
        ...responseBody,
        createdAt: updated.createdAt,
      },
    });
  } catch (error) {
    console.error("Could not update chat history item:", error);
    response.status(500).json({ error: "Could not update this chat." });
  }
});

queryRouter.delete("/history/:companyId/:chatId", async (request: Request, response: Response) => {
  const companyId = String(request.params.companyId);
  const chatId = String(request.params.chatId);
  if (!/^\d+$/.test(chatId)) {
    response.status(400).json({ error: "Invalid chat ID." });
    return;
  }

  try {
    if (!(await companyExists(companyId))) {
      response.status(404).json({ error: "Company not found." });
      return;
    }
    if (!(await deleteSearchHistoryItem(chatId, companyId))) {
      response.status(404).json({ error: "Chat not found." });
      return;
    }
    response.json({ deleted: true });
  } catch (error) {
    console.error("Could not delete chat history item:", error);
    response.status(500).json({ error: "Could not delete this chat." });
  }
});

queryRouter.delete("/history/:companyId", async (request: Request, response: Response) => {
  try {
    const companyId = String(request.params.companyId);
    if (!(await companyExists(companyId))) {
      response.status(404).json({ error: "Company not found." });
      return;
    }
    await clearSearchHistory(companyId);
    response.json({ cleared: true });
  } catch (error) {
    console.error("Could not clear query history:", error);
    response.status(500).json({ error: "Could not clear search history in PostgreSQL." });
  }
});

function publicErrorMessage(error: unknown): string {
  if (!error || typeof error !== "object") {
    return typeof error === "string"
      ? error
      : "The request failed.";
  }

  const details = error as {
    code?: string;
    status?: number;
    statusCode?: number;
    message?: string;
    cause?: { code?: string };
  };
  const status = details.status ?? details.statusCode;
  if (
    details.message === "fetch failed" ||
    details.cause?.code === "EACCES" ||
    details.cause?.code === "ENETUNREACH"
  ) {
    return "The backend cannot reach Azure OpenAI. Check the endpoint and network connection.";
  }

  if (status === 401 || status === 403) {
    return "Azure OpenAI rejected the API key or endpoint credentials.";
  }
  if (status === 404) {
    return "Azure OpenAI could not find the configured deployment. Check the deployment name and endpoint.";
  }
  if (status === 429) {
    return "Azure OpenAI rate limit or quota reached.";
  }
  if (status === 503) {
    return "Azure OpenAI is temporarily unavailable or overloaded.";
  }
  if (status === 504) {
    return "Azure OpenAI timed out while processing the request.";
  }
  if (status === 500 || status === 502) {
    return "Azure OpenAI is temporarily having trouble.";
  }
  if (details.code === "ECONNREFUSED" || details.code === "ENOTFOUND") {
    return "The database could not be reached. ";
  }
  if (details.code === "28P01") {
    return "PostgreSQL rejected the database credentials.";
  }
  if (details.code === "3D000") {
    return "The database does not exist.";
  }
  if (details.code === "42P01" || details.code === "42703") {
    return "The generated query refers to a table or column that is missing from the database.";
  }

  return details.message?.trim() || `The request failed${details.code ? ` (${details.code})` : ""}.`;
}

queryRouter.post("/:companyId", async (request: Request, response: Response) => {
  const question: unknown = request.body?.question;
  const companyId = String(request.params.companyId);

  if (typeof question !== "string" || question.trim().length === 0) {
    response.status(400).json({ error: "Enter a question." });
    return;
  }

  if (question.length > 1000) {
    response.status(400).json({ error: "Question is too long." });
    return;
  }

  try {
    const companyRows = await runReadOnlyQuery("SELECT id, name FROM companies WHERE id = $1", [companyId]);
    if (companyRows.length === 0) {
      response.status(404).json({ error: "Company not found." });
      return;
    }
    const company = companyRows[0] as { id: string; name: string };
    const mentionedCompanies = await runReadOnlyQuery(
      `SELECT id, name FROM companies
       WHERE name IS NOT NULL
         AND POSITION(LOWER(name) IN LOWER($1)) > 0
         AND id::text <> $2::text`,
      [question.trim(), companyId],
    );
    if (mentionedCompanies.length > 0) {
      response.status(403).json({ error: "No access" });
      return;
    }

    try {
      await recordCompanyQuery(companyId, question.trim());
    } catch (trackingError) {
      console.error("Company query could not be recorded in chat_assist:", trackingError);
    }

    for (const [flowId, payment] of pendingDemoPayments) {
      if (payment.expiresAt <= Date.now()) pendingDemoPayments.delete(flowId);
    }
    const paymentFlowId = typeof request.body?.paymentFlowId === "string" ? request.body.paymentFlowId : "";
    if (isDemoPaymentConfirmation(question.trim())) {
      const pending = paymentFlowId ? pendingDemoPayments.get(paymentFlowId) : undefined;
      if (!pending || pending.expiresAt <= Date.now()) {
        if (paymentFlowId) pendingDemoPayments.delete(paymentFlowId);
        await sendDemoPaymentReply(response, question.trim(), companyId, "There is no active demo payment to confirm. Start the payment request again.", { paymentFlowComplete: true });
        return;
      }
      if (pending.companyId !== companyId) {
        response.status(403).json({ error: "No access" });
        return;
      }
      const enteredOtp = question.match(/\b\d{4}\b/)?.[0] ?? "";
      if (enteredOtp !== pending.otp) {
        pending.failedAttempts += 1;
        if (pending.failedAttempts >= 3) {
          pendingDemoPayments.delete(paymentFlowId);
          await sendDemoPaymentReply(response, question.trim(), companyId, "That OTP was incorrect. This demo payment expired after three failed attempts; start again to request a new code.", { paymentFlowComplete: true });
          return;
        }
        await sendDemoPaymentReply(response, question.trim(), companyId, `That OTP is incorrect. You have ${3 - pending.failedAttempts} attempts remaining.`, { paymentFlowId });
        return;
      }

      pendingDemoPayments.delete(paymentFlowId);
      const answer = `Demo payment confirmed for ${pending.beneficiaryName}: ${pending.amount} ${pending.currency}`;
      await sendDemoPaymentReply(response, question.trim(), companyId, answer, { paymentFlowComplete: true });
      return;
    }

    if (isDemoPaymentRequest(question.trim())) {
      const details = await extractDemoPaymentRequest(question.trim());
      if (!details.amount) {
        await sendDemoPaymentReply(response, question.trim(), companyId, "What amount should I use for this demo payment?");
        return;
      }
      if (details.criteria.length === 0) {
        await sendDemoPaymentReply(response, question.trim(), companyId, "Please identify the beneficiary by a field and value, such as first name, last name, email, phone number, or account number.");
        return;
      }

      const columns: Record<string, string> = {
        beneficiary_name: "CONCAT_WS(' ', bp.first_name, bp.middle_name, bp.last_name, bp.nick_name)",
        first_name: "bp.first_name", middle_name: "bp.middle_name", last_name: "bp.last_name",
        nick_name: "bp.nick_name", email: "bp.email", primary_contact: "bp.primary_contact",
        phone_country_code: "bp.phone_country_code", recipient_type: "bp.recipient_type",
        account_id: "bp.account_id", ecrn: "bp.ecrn", external_template_id: "bp.external_template_id",
        identification_type_code_value: "bp.identification_type_code_value", account_number: "bd.account_number",
        iban: "bd.iban", currency_code: "bd.currency_code", bank_name: "bd.bank_name",
        swift_code: "bd.swift_code", bic_code: "bd.bic_code", routing_number: "bd.routing_number",
        branch_code: "bd.branch_code", bc_number: "bd.bc_number", transfer_mode: "bd.transfer_mode",
      };
      const values: unknown[] = [companyId];
      const predicates = details.criteria.map(({ field, value }) => {
        const column = columns[field];
        if (!column) return "FALSE";
        values.push(value);
        return `POSITION(LOWER($${values.length}) IN LOWER(COALESCE(${column}::text, ''))) > 0`;
      });
      const query = `SELECT DISTINCT bp.id::text AS id, bp.first_name, bp.middle_name, bp.last_name, bp.nick_name,
                            bd.account_number, bd.iban, bd.bank_name, bd.bic_code, bd.swift_code, bd.routing_number,
                            bd.currency_code, bd.bank_country, bd.bank_branch, bd.transfer_mode
                     FROM beneficiary_payees bp
                     JOIN beneficiary_bankdetails bd ON bd.beneficiary_payee_id::text = bp.id::text
                     WHERE bp.company_id::text = $1::text AND bd.company_id::text = $1::text
                       AND (${predicates.join(" AND ")})`;
      const matches = await runReadOnlyQuery(query, values) as Array<Record<string, unknown>>;
      if (matches.length === 0) {
        await sendDemoPaymentReply(response, question.trim(), companyId, "No data available for a beneficiary matching those details in the selected company.");
        return;
      }
      if (matches.length > 1) {
        await sendDemoPaymentReply(response, question.trim(), companyId, "More than one bank account matched. Add the beneficiary's account number or another identifying detail.");
        return;
      }

      const beneficiary = matches[0];
      const beneficiaryName = [beneficiary.first_name, beneficiary.middle_name, beneficiary.last_name]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .join(" ") || String(beneficiary.nick_name ?? "Beneficiary");
      const currency = details.currency ?? "AED";
      const otp = randomInt(0, 10_000).toString().padStart(4, "0");
      const newFlowId = randomBytes(24).toString("hex");
      pendingDemoPayments.set(newFlowId, {
        companyId,
        otp,
        amount: details.amount,
        currency,
        beneficiaryName,
        expiresAt: Date.now() + 5 * 60 * 1000,
        failedAttempts: 0,
      });
      const answer = "Demo payment details are ready for review. No money has been sent. Enter the demo OTP on the review page to confirm.";
      const paymentDetails = {
        beneficiaryName,
        amount: details.amount,
        currency,
        bankName: beneficiary.bank_name ?? "Not provided",
        accountNumber: maskBankDetails({ account_number: beneficiary.account_number }).account_number ?? "Not provided",
        iban: maskBankDetails({ iban: beneficiary.iban }).iban ?? "Not provided",
        swiftCode: maskBankDetails({ swift_code: beneficiary.swift_code ?? beneficiary.bic_code }).swift_code ?? "Not provided",
        routingNumber: maskBankDetails({ routing_number: beneficiary.routing_number }).routing_number ?? "Not provided",
        bankCountry: beneficiary.bank_country ?? "Not provided",
        bankBranch: beneficiary.bank_branch ?? "Not provided",
        transferMode: beneficiary.transfer_mode ?? "Not provided",
        matchedBy: details.criteria.map(({ field, value }) => `${field}: ${value}`).join(", "),
      };
      await sendDemoPaymentReply(response, question.trim(), companyId, answer, {
        historyAnswer: `Demo payment prepared for ${beneficiaryName}, amount ${details.amount} ${currency}. No real payment was sent.`,
        paymentFlowId: newFlowId,
        demoOtp: otp,
        paymentDetails,
      });
      return;
    }

    const scopedQuestion = `Selected company: ${JSON.stringify(company.name)}. User question: ${question.trim()}`;
    const { answer, normalizedText, webpageUsed, databaseRows } = await askDatabaseAndWebThroughMcp(scopedQuestion, companyId);
    const resultBody = {
      answer,
      normalizedText,
      webpageUsed,
      ...(databaseRows ? { databaseRows, webpageAnswer: answer } : {}),
    };

    try {
      const savedEntry = await saveSearchHistory(question.trim(), { ...resultBody, companyId });
      const historyEntry = {
        id: savedEntry.id,
        question: savedEntry.question,
        ...resultBody,
        createdAt: savedEntry.createdAt,
      };
      response.json({ ...resultBody, historyEntry, historySaved: true });
    } catch (historyError) {
      console.error("Query succeeded but search history could not be saved:", historyError);
      response.json({ ...resultBody, historySaved: false });
    }
  } catch (error) {
    console.error("Query request failed:", error);
    if (error instanceof Error && error.message === "No access") {
      response.status(403).json({ error: "No access" });
      return;
    }
    if (error instanceof Error && error.message === "Irrelevant question") {
      response.status(400).json({ error: "Irrelevant question" });
      return;
    }
    response.status(500).json({
      error: publicErrorMessage(error),
    });
  }
});
