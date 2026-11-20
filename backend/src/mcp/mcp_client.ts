import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createDatabaseMcpServer } from "./database_server.js";
import { normalizeText } from "../utils/text_normalizer.js";

const client = new Client({ name: "question-api", version: "1.0.0" });
let connectPromise: Promise<void> | undefined;

async function connect(): Promise<void> {
  const server = createDatabaseMcpServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
}

export type OverallQueryResult = {
  answer: string;
  normalizedText: string;
  webpageUsed?: boolean;
  databaseRows?: unknown[];
};

export async function askDatabaseAndWebThroughMcp(question: string, companyId: string): Promise<OverallQueryResult> {
  connectPromise ??= connect();
  await connectPromise;

  const result = await client.callTool({
    name: "ask_database_and_web",
    arguments: { question, companyId },
  });
  const textResult = result.content.find((part) => part.type === "text");
  if (result.isError || textResult?.type !== "text") {
    throw new Error(textResult?.type === "text" ? textResult.text : "Combined MCP query returned no answer.");
  }

  try {
    const parsed = JSON.parse(textResult.text) as { answer?: unknown; normalizedText?: unknown; webpageUsed?: unknown; databaseRows?: unknown };
    if (parsed && typeof parsed.answer === "string") {
      return {
        answer: parsed.answer,
        normalizedText:
          typeof parsed.normalizedText === "string"
            ? parsed.normalizedText
            : normalizeText(parsed.answer),
        ...(typeof parsed.webpageUsed === "boolean" ? { webpageUsed: parsed.webpageUsed } : {}),
        ...(Array.isArray(parsed.databaseRows) ? { databaseRows: parsed.databaseRows } : {}),
      };
    }
  } catch {
  }

  return {
    answer: textResult.text,
    normalizedText: normalizeText(textResult.text),
  };
}

