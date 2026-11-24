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
  receiptDetails?: Record<string, unknown>;
  paymentFlowId?: string;
  paymentFlowComplete?: boolean;
  createdAt: string | number;
};

type Company = { id: string; name: string };
type PaymentReview = { paymentFlowId: string; demoOtp: string; details: Record<string, unknown> };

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

function DatabaseTable({ rows }: { rows: unknown[] }) {
  if (rows.length === 0) return <p className="table-empty">No data available.</p>;
  const records = rows.map((row) => row && typeof row === "object" && !Array.isArray(row)
    ? row as Record<string, unknown>
    : { result: row });
  const isHiddenColumn = (column: string) => {
    const normalized = column.replace(/[^a-z0-9]/gi, "").toLowerCase();
    return normalized === "id" || normalized.endsWith("id") ||
      ["createdat", "updatedat", "deletedat", "createdby", "updatedby", "deletedby"].includes(normalized);
  };
  const columns = [...new Set(records.flatMap((row) => Object.keys(row).filter((column) => !isHiddenColumn(column))))];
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
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [chatActionBusyId, setChatActionBusyId] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<Company | null>(null);
  const [companiesLoading, setCompaniesLoading] = useState(true);
  const [paymentFlowId, setPaymentFlowId] = useState<string | null>(null);
  const [paymentReview, setPaymentReview] = useState<PaymentReview | null>(null);
  const [paymentOtp, setPaymentOtp] = useState("");
  const [paymentOtpError, setPaymentOtpError] = useState("");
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
        if (isCurrent) setHistory(Array.isArray(savedHistory) ? savedHistory : []);
      })
      .catch(() => {
        if (isCurrent) setNotice("Could not load chat history.");
      });
    return () => { isCurrent = false; };
  }, [selectedCompany]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [history, loading, paymentReview]);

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
        body: JSON.stringify({ question: submittedQuestion, ...(paymentFlowId ? { paymentFlowId } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
      const answer = typeof data.answer === "string" ? data.answer : "";
      if (typeof data.paymentFlowId === "string") setPaymentFlowId(data.paymentFlowId);
      if (data.paymentFlowComplete === true) setPaymentFlowId(null);
      if (
        typeof data.paymentFlowId === "string" &&
        typeof data.demoOtp === "string" &&
        data.paymentDetails && typeof data.paymentDetails === "object"
      ) {
        setPaymentReview({
          paymentFlowId: data.paymentFlowId,
          demoOtp: data.demoOtp,
          details: data.paymentDetails as Record<string, unknown>,
        });
        setPaymentOtp("");
        setPaymentOtpError("");
      }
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

  async function handleReceiptUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!selectedCompany) {
      setNotice("Choose a company before uploading a receipt.");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".pdf") || (file.type && file.type !== "application/pdf")) {
      setNotice("Select a PDF bank receipt.");
      return;
    }
    if (file.size === 0 || file.size > 10 * 1024 * 1024) {
      setNotice("The PDF must be smaller than 10 MB.");
      return;
    }

    setReceiptUploading(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch(`/api/query/${encodeURIComponent(selectedCompany.id)}/bank-receipts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/pdf",
          "X-File-Name": encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await response.json().catch(() => null);
      if (!data) throw new Error(`Receipt processing failed (HTTP ${response.status}). The server did not return a JSON response.`);
      if (!response.ok) throw new Error(data.error ?? "Could not upload the receipt.");
      const details = data.details && typeof data.details === "object" ? data.details as Record<string, unknown> : {};
      setHistory((current) => [...current, {
        id: `receipt-${Date.now()}`,
        question: `Uploaded receipt: ${file.name}`,
        answer: "I recognized the receipt text and sent it to Qwen to extract these details. Please review them before using them.",
        normalizedText: "I recognized the receipt text and sent it to Qwen to extract these details. Please review them before using them.",
        receiptDetails: details,
        createdAt: new Date().toISOString(),
      }].slice(-20));
      setNotice(`Receipt processed for ${selectedCompany.name}. Review the extracted details in chat.`);
    } catch (uploadError) {
      setNotice(uploadError instanceof Error ? uploadError.message : "Could not upload the receipt.");
    } finally {
      setReceiptUploading(false);
    }
  }

  async function handleConfirmPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCompany || !paymentReview || loading) return;
    const code = paymentOtp.trim();
    if (!/^\d{4}$/.test(code)) {
      setPaymentOtpError("Enter the four-digit OTP.");
      return;
    }

    setLoading(true);
    setPaymentOtpError("");
    try {
      const response = await fetch(`/api/query/${encodeURIComponent(selectedCompany.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: `confirm ${code}`, paymentFlowId: paymentReview.paymentFlowId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status}).`);
      if (data.paymentFlowComplete === true) {
        const answer = typeof data.answer === "string" ? data.answer : "The demo payment has been confirmed.";
        setPaymentReview(null);
        setPaymentFlowId(null);
        setPaymentOtp("");
        setHistory((current) => [...current, {
          id: `local-${Date.now()}`,
          question: "Confirm demo payment",
          answer,
          normalizedText: answer,
          createdAt: new Date().toISOString(),
        }].slice(-20));
      } else {
        setPaymentOtpError(typeof data.answer === "string" ? data.answer : "The OTP could not be verified.");
      }
    } catch (confirmError) {
      setPaymentOtpError(confirmError instanceof Error ? confirmError.message : "The payment could not be confirmed.");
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
      setPaymentFlowId(null);
      setPaymentReview(null);
    } catch (clearError) {
      setNotice(clearError instanceof Error ? clearError.message : "Could not clear chat history.");
    }
  }

  async function updateChat(entry: HistoryEntry, question: string) {
    if (!selectedCompany || !/^\d+$/.test(entry.id)) {
      setNotice("This chat is not saved yet, so it cannot be edited.");
      return false;
    }
    setChatActionBusyId(entry.id);
    setNotice("");
    try {
      const response = await fetch(`/api/query/history/${encodeURIComponent(selectedCompany.id)}/${encodeURIComponent(entry.id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not update this chat.");
      const updatedEntry = data.historyEntry as HistoryEntry;
      setHistory((current) => current.map((item) => item.id === entry.id ? updatedEntry : item));
      return true;
    } catch (updateError) {
      setNotice(updateError instanceof Error ? updateError.message : "Could not update this chat.");
      return false;
    } finally {
      setChatActionBusyId(null);
    }
  }

  async function handleDeleteChat(entry: HistoryEntry) {
    if (!selectedCompany || !/^\d+$/.test(entry.id)) {
      setNotice("This chat is not saved yet, so it cannot be deleted individually.");
      return;
    }
    setChatActionBusyId(entry.id);
    setNotice("");
    try {
      const response = await fetch(`/api/query/history/${encodeURIComponent(selectedCompany.id)}/${encodeURIComponent(entry.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not delete this chat.");
      setHistory((current) => current.filter((item) => item.id !== entry.id));
    } catch (deleteError) {
      setNotice(deleteError instanceof Error ? deleteError.message : "Could not delete this chat.");
    } finally {
      setChatActionBusyId(null);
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
        {selectedCompany && <button className="clear-history" type="button" onClick={() => { setSelectedCompany(null); setHistory([]); setPaymentFlowId(null); setPaymentReview(null); setEditingChatId(null); }}>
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
        {history.length === 0 && !loading && !paymentReview ? (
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
              const responseText = rawResponseText;
              const hasAssistantContent = Boolean(responseText.trim()) || databaseRows !== undefined;
              const createdAt = new Date(entry.createdAt);
              return (
                <article className="conversation-turn" key={entry.id}>
                  <div className="chat-actions">
                    {editingChatId === entry.id ? (
                      <div className="chat-edit-form">
                        <input aria-label="Edit chat question" maxLength={1000} value={editDraft} onChange={(event) => setEditDraft(event.target.value)} />
                        <button type="button" disabled={chatActionBusyId === entry.id || !editDraft.trim()} onClick={async () => {
                          const saved = await updateChat(entry, editDraft.trim());
                          if (saved) setEditingChatId(null);
                        }}>Save</button>
                        <button type="button" onClick={() => setEditingChatId(null)}>Cancel</button>
                      </div>
                    ) : <>
                      <button type="button" disabled={chatActionBusyId === entry.id} onClick={() => { setEditDraft(entry.question); setEditingChatId(entry.id); }}>Edit question</button>
                      <button type="button" className="delete-chat" disabled={chatActionBusyId === entry.id} onClick={() => { void handleDeleteChat(entry); }}>Delete</button>
                    </>}
                  </div>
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
                          <DatabaseTable rows={databaseRows} />
                        </>
                      ) : responseText ? (
                        <>
                          <AnswerContent text={responseText} />
                          {entry.receiptDetails && <dl className="receipt-details">
                            {Object.entries(entry.receiptDetails).map(([field, value]) => (
                              <div className="receipt-detail-row" key={field}>
                                <dt>{field.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase())}</dt>
                                <dd>{value == null || value === "" ? "Not found" : String(value)}</dd>
                              </div>
                            ))}
                          </dl>}
                        </>
                      ) : null}
                    </div>
                  </div>}
                </article>
              );
            })}
            {paymentReview && <article className="conversation-turn">
              <div className="message-row assistant-row">
                <div className="assistant-avatar" aria-hidden="true">✳</div>
                <div className="message assistant-message payment-review-card">
                  <p className="eyebrow">DEMO PAYMENT</p>
                  <h2 id="payment-review-title">Review payment details</h2>
                  <p className="payment-review-intro">These details were extracted from your request and the selected company’s beneficiary records.</p>
                  <dl className="payment-detail-list">
                    {Object.entries(paymentReview.details).map(([field, value]) => (
                      <div className="payment-detail-row" key={field}>
                        <dt>{field.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase())}</dt>
                        <dd>{value == null || value === "" ? "Not provided" : String(value)}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="demo-otp-note">
                    <span>Demo OTP: <strong>{paymentReview.demoOtp}</strong></span>
                    <small>Notification delivery will be added later. This demo code expires in five minutes.</small>
                  </div>
                  <form className="payment-otp-form" onSubmit={handleConfirmPayment}>
                    <label htmlFor="payment-otp">Enter OTP to confirm</label>
                    <div className="payment-otp-controls">
                      <input
                        id="payment-otp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{4}"
                        maxLength={4}
                        value={paymentOtp}
                        onChange={(event) => setPaymentOtp(event.target.value.replace(/\D/g, "").slice(0, 4))}
                        placeholder="4-digit OTP"
                        required
                      />
                      <button type="submit" disabled={loading || paymentOtp.length !== 4}>
                        {loading ? "Checking…" : "Confirm demo payment"}
                      </button>
                    </div>
                    {paymentOtpError && <p className="payment-otp-error" role="alert">{paymentOtpError}</p>}
                  </form>
                  <button className="payment-cancel" type="button" onClick={() => { setPaymentReview(null); setPaymentFlowId(null); setPaymentOtp(""); setPaymentOtpError(""); }}>
                    Cancel
                  </button>
                  <p className="payment-demo-disclaimer">Demo only. No money will be moved and no transaction will be created.</p>
                </div>
              </div>
            </article>}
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
        <div className="receipt-upload-control">
          <label htmlFor="bank-receipt-file">{receiptUploading ? "Uploading receipt..." : "Upload bank receipt PDF"}</label>
          <input id="bank-receipt-file" type="file" accept="application/pdf,.pdf" onChange={handleReceiptUpload} disabled={receiptUploading} />
          <span>PDF, up to 10 MB</span>
        </div>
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
