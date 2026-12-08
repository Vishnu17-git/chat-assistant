# Ask Your Data

Ask Your Data is a company-scoped financial support assistant. Users select a company, ask questions about business records or configured payment rates, and upload bank receipt PDFs for OCR and field extraction.

## Table of contents

- [Features](#features)
- [Architecture](#architecture)
- [Workflows](#workflows)
- [Technology stack](#technology-stack)
- [Getting started](#getting-started)
- [Local development](#local-development)
- [Environment variables](#environment-variables)
- [Security and limitations](#security-and-limitations)
- [Project structure](#project-structure)
- [Knowledge graph (graphify)](#knowledge-graph-graphify)

## Features

- Ask company-scoped questions about transactions, companies, users, and beneficiaries.
- Retrieve payment rates from the configured rates endpoint.
- Upload bank receipt PDFs and extract receipt fields with OCR and Azure OpenAI.
- Load, edit, and delete company chat history.
- Prepare a demo beneficiary payment review using a temporary OTP. The demo does not transfer money or create a transaction.

## Architecture

```mermaid
flowchart LR
  U[User browser<br/>React chat UI] -->|HTTPS| FE[Frontend<br/>Nginx static app]
  FE -->|API proxy| BE[Backend API<br/>Node.js and Express]
  BE -->|Company-scoped read-only queries<br/>history and receipt storage| PG[(PostgreSQL)]
  BE -->|Question planning and extraction| AO[Azure OpenAI]
  BE -->|Synonym expansion| TS[Typesense]
  BE -->|Rates lookup| RATE[Configured payment rates API]
  BE -->|PDF text extraction| OCR[OCR service<br/>FastAPI, PaddleOCR, PyMuPDF]
  OCR -->|Recognized text| BE
```

The frontend is served by Nginx, which forwards API requests to the Express backend. PostgreSQL stores the application's business data and chat history. The OCR service runs separately from the Compose containers.

## Workflows

### Ask a financial question

1. The user selects a company and submits a question.
2. The backend checks the company and records the query.
3. The Azure OpenAI MCP client discovers the available tools and chooses whether to invoke the question workflow.
4. The MCP tool plans whether the answer needs business records, the rates endpoint, or both. Database queries are validated, scoped to the selected company, and run in a read-only transaction.
5. When rates are needed, the backend fetches the configured endpoint and generates an answer from the retrieved data.
6. The answer and chat history are returned to the frontend.

The Azure OpenAI tool-selection request is an additional model call. MCP provides the tool interface; it does not inherently reduce token use.

### Upload a receipt

1. The user uploads a PDF no larger than 10 MB.
2. The backend verifies the selected company and sends the PDF to the OCR service.
3. PaddleOCR extracts text from PDFs of 1 to 20 pages.
4. Azure OpenAI extracts receipt fields from that text.
5. The PDF is stored in PostgreSQL and the extracted fields are displayed for review.

### Chat history and demo payments

Chat history can be loaded, edited, deleted, or cleared for a company. Bank details are masked in query results. The demo payment flow can match a beneficiary and prepare a review with a temporary OTP; it does not execute a real payment.

## Technology stack

| Area | Technology | Purpose |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Vite | Company selection, chat, results, and receipt upload |
| Web serving | Nginx, Docker | Serves the frontend and proxies API requests |
| Backend | Node.js 24, Express 5, TypeScript | API routes, validation, orchestration, and company scoping |
| Database | PostgreSQL, node-postgres | Business data, chat history, query log, and uploaded PDFs |
| Language model | Azure OpenAI | MCP tool selection, question planning, SQL generation, receipt extraction, and answers |
| Search helper | Typesense | Synonym expansion for user questions |
| OCR | Python, FastAPI, PaddleOCR, PyMuPDF | Reads receipt PDFs and returns recognized text |
| Tool orchestration | Model Context Protocol (MCP) | Advertises the question workflow to the Azure OpenAI MCP client |

## Getting started

### Prerequisites

- Docker with Docker Compose
- Access to the PostgreSQL business database
- Azure OpenAI endpoint, API key, and chat deployment
- Python for the OCR service

### Configure credentials

Create `backend/src/.env` and set `DATABASE_URL`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, and `AZURE_OPENAI_CHAT_DEPLOYMENT`. The PostgreSQL host must be reachable from Docker. If PostgreSQL runs on the same computer, use `host.docker.internal` as its host. Keep credentials private and do not commit the `.env` file.

### Start the OCR service

Run in a terminal:

```powershell
cd ocr_service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

PaddleOCR may download model files the first time it starts.

### Start the application

From the repository root, run:

```sh
docker compose up --build
```

Open [http://localhost:8080](http://localhost:8080). Stop the services with `Ctrl+C` or run `docker compose down`.

Docker Compose starts the frontend, backend, and Typesense. PostgreSQL remains an external dependency, and the OCR service runs on the host at port `8001` by default.

## Local development

Install dependencies in both the `backend` and `frontend` directories with `npm install`. Run each service in its own terminal:

```sh
# Backend
cd backend
npm run dev
```

```sh
# Frontend
cd frontend
npm run dev
```

Start PostgreSQL, Typesense, and the OCR service separately. Configure the Vite development proxy to point to the local backend.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `AZURE_OPENAI_API_KEY` | Yes | Azure OpenAI API key |
| `AZURE_OPENAI_ENDPOINT` | Yes | Azure OpenAI resource endpoint |
| `AZURE_OPENAI_CHAT_DEPLOYMENT` | Yes | Configured chat deployment name |
| `AZURE_OPENAI_API_VERSION` | No | Defaults to `v1` |
| `TYPESENSE_API_KEY` | No | Must match Compose; defaults to `5002` |
| `TYPESENSE_HOST` | No | In Compose, set to `http://typesense:8108` |
| `TYPESENSE_SYNONYM_SET` | No | Synonym set name; defaults to `query-abbreviations` |
| `PADDLEOCR_URL` | No | Compose default is `http://host.docker.internal:8001/ocr` |

## Security and limitations

- Business queries run in a read-only transaction with a five-second statement timeout.
- Generated SQL is restricted to `SELECT` statements and scoped to the selected company.
- Bank account details are masked before query results are displayed.
- The configured rates endpoint is currently defined in backend code.
- Typesense currently provides synonym expansion; it is not used as a vector document index.
- Receipt text is used to extract fields during upload. Uploaded documents are not currently indexed for RAG search.
- The payment confirmation flow is a demo and does not move money.

## Project structure

| Path | Description |
| --- | --- |
| `frontend/` | React chat interface and Vite configuration |
| `backend/src/routes/` | Express API routes for queries, history, and receipt uploads |
| `backend/src/services/` | PostgreSQL, Azure OpenAI, Typesense, and webpage integrations |
| `backend/src/mcp/` | MCP tool server and Azure OpenAI client orchestration |
| `ocr_service/` | FastAPI PDF OCR service |
| `compose.yaml` | Local frontend, backend, and Typesense services |
| `graphify-out/` | Generated knowledge graph of the codebase (see below) |

## Knowledge graph (graphify)

A [graphify](https://github.com/safishamsi/graphify) knowledge graph of this repository is generated in `graphify-out/`. It covers the code (AST), the Markdown docs, and the architecture diagram: 351 nodes, 479 edges, 16 communities.

| File | Purpose |
| --- | --- |
| `graphify-out/GRAPH_REPORT.md` | Plain-language summary: central nodes, communities, suggested questions |
| `graphify-out/graph.html` | Interactive graph; open it in a browser |
| `graphify-out/graph.json` | Queryable graph data |

Query it from the repository root:

```sh
graphify query "how does a question reach the database?"
graphify path "query_routes.ts" "database_server.ts"
graphify explain "scopeQueryToCompany"
```

After changing code, refresh the graph with `graphify update .`. It is AST-only and needs no API key. The graph does not yet include `AGENTS.md`, `frontend/index.html`, `ocr_service/requirements.txt`, or the image assets.
