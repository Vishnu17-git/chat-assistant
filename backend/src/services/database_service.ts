import { Pool } from "pg";
import { env } from "../config/env.js";

const pool = new Pool({
  connectionString: env.databaseUrl,
});

export type SearchHistoryItem = {
  [key: string]: unknown;
  id: string;
  question: string;
  response: unknown;
  createdAt: Date | string;
};

export async function initializeSearchHistory(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.ask_data_query_history (
      id BIGSERIAL PRIMARY KEY,
      question TEXT NOT NULL,
      response JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.chat_assist (
      id BIGSERIAL PRIMARY KEY,
      company_name TEXT NOT NULL,
      company_queries TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.bank_receipts (
      id BIGSERIAL PRIMARY KEY,
      company_id TEXT NOT NULL,
      company_name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      file_size_bytes INTEGER NOT NULL,
      file_data BYTEA NOT NULL,
      uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

export async function saveBankReceipt(input: {
  companyId: string;
  companyName: string;
  fileName: string;
  fileData: Buffer;
}): Promise<{ fileName: string; fileSizeBytes: number; uploadedAt: Date | string }> {
  const result = await pool.query<{ fileName: string; fileSizeBytes: number; uploadedAt: Date | string }>(
    `INSERT INTO public.bank_receipts (company_id, company_name, file_name, file_size_bytes, file_data)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING file_name AS "fileName", file_size_bytes AS "fileSizeBytes", uploaded_at AS "uploadedAt"`,
    [input.companyId, input.companyName, input.fileName, input.fileData.byteLength, input.fileData],
  );
  return result.rows[0];
}

export async function saveSearchHistory(question: string, responseBody: unknown): Promise<SearchHistoryItem> {
  const result = await pool.query<SearchHistoryItem>(
    `INSERT INTO public.ask_data_query_history (question, response)
     VALUES ($1, $2::jsonb)
     RETURNING id::text AS id, question, response, created_at AS "createdAt"`,
    [question, JSON.stringify(responseBody)],
  );
  return result.rows[0];
}

export async function recordCompanyQuery(companyId: string, question: string): Promise<void> {
  const company = await pool.query<{ name: string }>(
    "SELECT name FROM companies WHERE id::text = $1::text LIMIT 1",
    [companyId],
  );
  const companyName = company.rows[0]?.name;
  if (!companyName) throw new Error("The selected company has no name to record.");

  await pool.query(
    `INSERT INTO public.chat_assist (company_name, company_queries)
     VALUES ($1, $2)`,
    [companyName, question],
  );
}

export async function getSearchHistory(limit: number, companyId: string): Promise<SearchHistoryItem[]> {
  const result = await pool.query<SearchHistoryItem>(
    `SELECT id::text AS id, question, response, created_at AS "createdAt"
     FROM public.ask_data_query_history
     WHERE response->>'companyId' = $2
     ORDER BY created_at ASC, id ASC
     LIMIT $1`,
    [limit, companyId],
  );
  return result.rows;
}

export async function deleteSearchHistoryItem(id: string, companyId: string): Promise<boolean> {
  const result = await pool.query(
    `DELETE FROM public.ask_data_query_history
     WHERE id = $1 AND response->>'companyId' = $2`,
    [id, companyId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function updateSearchHistoryItem(
  id: string,
  companyId: string,
  question: string,
  responseBody: unknown,
): Promise<SearchHistoryItem | undefined> {
  const result = await pool.query<SearchHistoryItem>(
    `UPDATE public.ask_data_query_history
     SET question = $3,
         response = $4::jsonb
     WHERE id = $1 AND response->>'companyId' = $2
     RETURNING id::text AS id, question, response, created_at AS "createdAt"`,
    [id, companyId, question, JSON.stringify(responseBody)],
  );
  return result.rows[0];
}

export async function clearSearchHistory(companyId: string): Promise<void> {
  await pool.query("DELETE FROM public.ask_data_query_history WHERE response->>'companyId' = $1", [companyId]);
}

export async function runReadOnlyQuery(sql: string, values: unknown[] = []) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5s'");

    const result = await client.query(sql, values);

    await client.query("COMMIT");
    return result.rows;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
