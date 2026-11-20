import { useEffect, useRef, useState } from "react";
import "./App.css";

type HistoryEntry = {
  id: string;
  question: string;
  answer?: string;
  normalizedText?: string;
  webpageUsed?: boolean;
  webpageAnswer?: string;
  databaseRows?: unknown[];
  rows?: unknown[];
  createdAt: string | number;
};

type Company = { id: string; name: string };

function AnswerContent({ text }: { text: string }) {
  const expandable = text.length > 520;
  if (!expandable) return <p className="message-copy">{text}</p>;
  return (
    <details className="expandable-answer">
      <summary>
        <span className="answer-preview">{text.slice(0, 360).trimEnd()}…</span>
        <span className="expand-label">Show full response</span>
      </summary>
      <p className="message-copy">{text}</p>
    </details>
  );
}

function hasNoMatchingData(text: string): boolean {
  return /^(?:there (?:is|are) no (?:matching )?(?:data|records|results)|no (?:matching )?(?:data|records|results) (?:was|were )?(?:found|available)|no results found)\b/i.test(text.trim());
}

function DatabaseTable({ rows }: { rows: unknown[] }) {
  if (rows.length === 0) return null;
  const records = rows.map((row) => row && typeof row === "object" && !Array.isArray(row)
    ? row as Record<string, unknown>
    : { result: row });
  const columns = [...new Set(records.flatMap((row) => Object.keys(row)))];
  const longTable = records.length > 6 || columns.length > 5;
  const shownRows = longTable ? records.slice(0, 4) : records;
  const renderTable = (tableRows: Record<string, unknown>[]) => (
    <div className="table-scroll">
      <table>
        <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>{tableRows.map((row, index) => (
          <tr key={index}>{columns.map((column) => {
            const value = row[column];
            const display = value == null ? "—" : typeof value === "object" ? JSON.stringify(value) : String(value);
            return (
              <td key={column}>
                {display.length > 100 ? (
                  <details className="cell-details">
                    <summary>{display.slice(0, 100)}…</summary>
                    <div>{display}</div>
                  </details>
                ) : display}
              </td>
            );
          })}</tr>
        ))}</tbody>
      </table>
    </div>
  );

  return (
    <div className="database-results">
      {longTable ? (
        <>
          {renderTable(shownRows)}
          <details className="expandable-table">
            <summary><span>Show all {records.length} rows</span></summary>
            {renderTable(records)}
          </details>
        </>
      ) : renderTable(records)}
    </div>
  );
}

function App() {
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);
  const [companiesLoading, setCompaniesLoading] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let isCurrent = true;
    fetch("/api/query/companies")
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load companies.");
        return data.companies as Company[];
      })
      .then((items) => { if (isCurrent) setCompanies(Array.isArray(items) ? items : []); })
      .catch(() => { if (isCurrent) setNotice("Could not load company names. Please refresh to try again."); })
      .finally(() => { if (isCurrent) setCompaniesLoading(false); });
    return () => { isCurrent = false; };
  }, []);

  useEffect(() => {
    if (!selectedCompany) return;
    let isCurrent = true;
    fetch(`/api/query/history/${encodeURIComponent(selectedCompany.id)}`)
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load chat history.");
        return data.history as HistoryEntry[];
      })
      .then((savedHistory) => {
        if (isCurrent) setHistory(Array.isArray(savedHistory) ? savedHistory.reverse() : []);
      })
      .catch(() => {
        if (isCurrent) setNotice("Could not load chat history.");
      });
    return () => { isCurrent = false; };
  }, [selectedCompany]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [history, loading]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedQuestion = question.trim();
    if (!submittedQuestion || loading) return;
    setLoading(true);
    setError("");
    setNotice("");
    setQuestion("");

    try {
      if (!selectedCompany) return;
      const response = await fetch(`/api/query/${encodeURIComponent(selectedCompany.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: submittedQuestion }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
      const answer = typeof data.answer === "string" ? data.answer : "";
      const databaseRows = Array.isArray(data.databaseRows) ? data.databaseRows : undefined;
      const entry = data.historyEntry as HistoryEntry | undefined;
      setHistory((current) => [...current, entry ?? {
        id: `local-${Date.now()}`,
        question: submittedQuestion,
        answer,
        normalizedText: typeof data.normalizedText === "string" ? data.normalizedText : answer,
        ...(databaseRows ? { databaseRows, webpageAnswer: answer } : {}),
        createdAt: new Date().toISOString(),
      }].slice(-20));
      if (data.historySaved === false) setNotice("The results were returned, but could not be saved to chat history.");
    } catch (requestError) {
      setQuestion(submittedQuestion);
      setError(requestError instanceof Error ? requestError.message : "The request failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleClearHistory() {
    setNotice("");
    try {
      if (!selectedCompany) return;
      const response = await fetch(`/api/query/history/${encodeURIComponent(selectedCompany.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not clear chat history.");
      setHistory([]);
    } catch (clearError) {
      setNotice(clearError instanceof Error ? clearError.message : "Could not clear chat history.");
    }
  }

  return (
    <main className="app">
      <header className="app-header">
        <div className="brand-mark" aria-hidden="true">✳</div>
        <div>
          <p className="eyebrow">{selectedCompany ? `ASSISTANT · ${selectedCompany.name}` : "ASSISTANT"}</p>
          <h1>Ask your data</h1>
        </div>
        {selectedCompany && <button className="clear-history" type="button" onClick={() => { setSelectedCompany(null); setHistory([]); }}>
          Change company
        </button>}
        {selectedCompany && <button className="clear-history" type="button" onClick={handleClearHistory} disabled={history.length === 0}>
          Clear chat
        </button>}
      </header>

      {!selectedCompany ? (
        <section className="company-gate" aria-labelledby="company-title">
          <div className="company-card">
            <span className="welcome-icon" aria-hidden="true">✦</span>
            <h2 id="company-title">Choose</h2>
            <label htmlFor="company-select">Company name</label>
            <select id="company-select" value="" disabled={companiesLoading || companies.length === 0} onChange={(event) => {
              const selected = companies.find((company) => company.id === event.target.value);
              if (selected) setSelectedCompany(selected);
            }}>
              <option value="">{companiesLoading ? "Loading companies…" : companies.length ? "Select a company" : "No companies found"}</option>
              {companies.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
            </select>
          </div>
        </section>
      ) : <>
      <section className="chat" aria-label="Chat history" aria-live="polite">
        {history.length === 0 && !loading ? (
          <div className="welcome">
            <span className="welcome-icon">✦</span>
            <h2>What would you like to know?</h2>
          </div>
        ) : (
          <div className="message-list">
            {history.map((entry) => {
              const databaseRows = Array.isArray(entry.databaseRows)
                ? entry.databaseRows
                : Array.isArray(entry.rows) ? entry.rows : undefined;
              const rawResponseText = databaseRows
                ? entry.webpageUsed ? entry.webpageAnswer || "" : ""
                : entry.normalizedText || entry.answer || "";
              const responseText = hasNoMatchingData(rawResponseText) ? "" : rawResponseText;
              const hasDatabaseRows = Boolean(databaseRows?.length);
              const hasAssistantContent = Boolean(responseText.trim()) || hasDatabaseRows;
              const createdAt = new Date(entry.createdAt);
              return (
                <article className="conversation-turn" key={entry.id}>
                  <div className="message-row user-row">
                    <div className="message user-message">
                      <p className="message-copy">{entry.question}</p>
                    </div>
                    <time dateTime={createdAt.toISOString()}>{createdAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
                  </div>
                  {hasAssistantContent && <div className="message-row assistant-row">
                    <div className="assistant-avatar" aria-hidden="true">✳</div>
                    <div className="message assistant-message">
                      {databaseRows ? (
                        <>
                          {responseText.trim() && <AnswerContent text={responseText} />}
                          {hasDatabaseRows && <DatabaseTable rows={databaseRows} />}
                        </>
                      ) : responseText ? (
                        <AnswerContent text={responseText} />
                      ) : null}
                    </div>
                  </div>}
                </article>
              );
            })}
            {loading && (
              <div className="message-row assistant-row">
                <div className="assistant-avatar" aria-hidden="true">✳</div>
                <div className="message assistant-message typing" role="status"><span></span><span></span><span></span><em>Looking through your data…</em></div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </section>

      {(error || notice) && <p className={error ? "error" : "history-notice"} role={error ? "alert" : "status"}>{error || notice}</p>}

      <form className="composer" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="question">Your question</label>
        <textarea
          id="question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Ask Here"
          rows={2}
          maxLength={1000}
          required
        />
        <button type="submit" disabled={loading || !question.trim()} aria-label="Send question">
          {loading ? <span className="send-spinner" /> : <span aria-hidden="true">↑</span>}
        </button>
        <span className="composer-hint">Enter to send · Shift + Enter for a new line</span>
      </form>
      </>}
    </main>
  );
}

export default App;
