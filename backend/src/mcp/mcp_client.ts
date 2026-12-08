import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createDatabaseMcpServer } from "./database_server.js";
import { normalizeText } from "../utils/text_normalizer.js";
import { createAzureOpenAiModel } from "../services/azure_openai_service.js";

const client = new Client({ name: "question-api", version: "1.0.0" });
let connectPromise: Promise<void> | undefined;
let toolsPromise: ReturnType<Client["listTools"]> | undefined;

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

  toolsPromise ??= client.listTools();
  const { tools } = await toolsPromise;
  if (tools.length === 0) throw new Error("The MCP server did not provide any tools.");

  const availableToolNames = new Set(tools.map((tool) => tool.name));
  const modelTools = tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description ?? "",
      parameters: tool.inputSchema,
    },
  }));
  const response = await createAzureOpenAiModel(3000).bindTools(modelTools).invoke([
    ["system", "You are a tool-using financial data assistant. For questions about company records, transactions, beneficiaries, payment rates, or FX, call an available tool. Do not answer data questions from memory. The backend supplies the trusted company ID; do not choose or change it. If the request is unrelated to these sources, reply exactly: Irrelevant question."],
    ["user", question],
  ]);
  const usage = response.usage_metadata;
  if (usage) {
    console.info("Azure OpenAI MCP tool-selection token usage:", {
      promptTokens: usage.input_tokens,
      completionTokens: usage.output_tokens,
      totalTokens: usage.total_tokens,
    });
  }

  const toolCall = response.tool_calls?.find(({ name }) => availableToolNames.has(name));
  if (!toolCall) {
    const text = typeof response.content === "string" ? response.content.trim() : "";
    if (text.toLowerCase() === "irrelevant question") throw new Error("Irrelevant question");
    throw new Error("The AI client did not select an MCP tool for this request.");
  }

  // The model provides query arguments, but company authorization stays in backend context.
  const result = await client.callTool({
    name: toolCall.name,
    arguments: { ...toolCall.args, question, companyId },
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

