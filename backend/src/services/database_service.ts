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

export async function getSearchHistory(limit: number, companyId: string): Promise<SearchHistoryItem[]> {
  const result = await pool.query<SearchHistoryItem>(
    `SELECT id::text AS id, question, response, created_at AS "createdAt"
     FROM public.ask_data_query_history
     WHERE response->>'companyId' = $2
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [limit, companyId],
  );
  return result.rows;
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
