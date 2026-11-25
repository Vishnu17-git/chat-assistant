# Ask Your Data

Ask Your Data is a company-scoped financial support assistant. Users choose a company, ask questions about business records or configured payment rates, and upload bank receipt PDFs for OCR and field extraction.

**[Open the interactive project guide](https://vishnu17-git.github.io/MCP-Db/)** · [View its HTML source](README.html)

> The interactive guide is hosted as a GitHub Pages site. Enable Pages for this repository and deploy from the `main` branch / root (or configure a Pages workflow) for the link above to be live.

## Architecture

```mermaid
flowchart LR
  U[User browser<br/>React chat UI] -->|HTTPS| FE[Frontend<br/>Nginx static app]
  FE -->|/api proxy| BE[Backend API<br/>Node.js · Express · TypeScript]
  BE -->|company scoped, read only SQL<br/>history and receipt storage| PG[(PostgreSQL)]
  BE -->|planning and answer generation| AO[Azure OpenAI]
  BE -->|synonym expansion| TS[Typesense]
  BE -->|rates lookup| RATE[Configured payment rates API]
  BE -->|PDF text extraction| OCR[OCR service<br/>FastAPI · PaddleOCR · PyMuPDF]
  OCR -->|recognized text| BE
```

## Main workflows

### Financial questions

1. The user selects a company and asks a question.
2. The backend checks the company and asks Azure OpenAI whether the question needs business records, the configured rates endpoint, or both.
3. Database queries are validated, limited to the selected company, and executed in a read-only transaction.
4. If needed, the backend fetches the configured rates endpoint and generates an answer from the retrieved content.
5. The answer and chat history are returned to the UI.

### Receipt upload

1. The user uploads a PDF (up to 10 MB).
2. The backend verifies the company and sends the PDF to the OCR service.
3. PaddleOCR extracts text from PDFs of 1–20 pages; Azure OpenAI extracts receipt fields.
4. The PDF is stored in PostgreSQL and extracted fields are shown for review.

### Chat history and demo payments

Chat history can be loaded, edited, deleted, or cleared per company. Bank details are masked in query results. The demo payment flow can prepare a beneficiary review with a temporary OTP; it does not transfer money or create a transaction.

## Technology

| Area | Technology | Role |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Vite | Company selection, chat, results, receipt upload |
| Web server | Nginx, Docker | Serves frontend and proxies API requests |
| Backend | Node.js 24, Express 5, TypeScript | API, orchestration, validation, company scoping |
| Database | PostgreSQL, node-postgres | Business data, history, query log, uploaded PDFs |
| Language model | Azure OpenAI | Question planning, SQL generation, receipt extraction, answers |
| Search helper | Typesense | Synonym expansion (not a vector document index) |
| OCR | Python, FastAPI, PaddleOCR, PyMuPDF | Reads receipt PDFs |
| Tool orchestration | Model Context Protocol (MCP) | Combined database and webpage question flow |

Receipt OCR text is currently used for extracting fields during upload. Uploaded documents are not yet indexed for RAG search.

## Run with Docker Compose

Prerequisites: Docker Compose, access to the PostgreSQL business database, Azure OpenAI credentials and deployment, and Python for the local OCR service.

1. Create `backend/src/.env` with `DATABASE_URL`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, and `AZURE_OPENAI_CHAT_DEPLOYMENT`. Use a PostgreSQL host reachable from Docker; for a database on the host, use `host.docker.internal`. Do not commit credentials.
2. Start the OCR service in one terminal:

   ```powershell
   cd ocr_service
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn main:app --host 0.0.0.0 --port 8001
   ```

3. From the repository root, start the application:

   ```sh
   docker compose up --build
   ```

4. Open [http://localhost:8080](http://localhost:8080). Stop with `Ctrl+C` or run `docker compose down`.

Compose starts the frontend, backend, and Typesense. PostgreSQL is external. PaddleOCR may download model files the first time it starts.

## Local development

Install dependencies from the `backend` and `frontend` directories using `npm install`, then run each in its own terminal:

```sh
# backend
cd backend
npm run dev

# frontend
cd frontend
npm run dev
```

Run PostgreSQL, Typesense, and the OCR service separately, and configure the frontend development proxy to reach the backend.

## Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `AZURE_OPENAI_API_KEY` | Yes | Azure OpenAI key |
| `AZURE_OPENAI_ENDPOINT` | Yes | Azure OpenAI resource endpoint |
| `AZURE_OPENAI_CHAT_DEPLOYMENT` | Yes | Configured deployment name |
| `AZURE_OPENAI_API_VERSION` | No | Defaults to `v1` |
| `TYPESENSE_API_KEY` | No | Must match Compose; defaults to `5002` |
| `TYPESENSE_HOST` | No | Compose service is `http://typesense:8108` |
| `PADDLEOCR_URL` | No | Compose default is `http://host.docker.internal:8001/ocr` |

## Security notes

- Business queries run in a read-only transaction with a five-second statement timeout.
- Generated SQL is restricted to `SELECT` and scoped to the selected company.
- Bank account details are masked before query results are displayed.
- The configured rates endpoint is currently defined in backend code.
- This assistant supports financial information workflows; the payment confirmation is demo-only.
