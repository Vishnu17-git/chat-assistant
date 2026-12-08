# Graph Report - New folder  (2026-12-08)

## Corpus Check
- Corpus is ~17,477 words - fits in a single context window. You may not need a graph.

## Summary
- 351 nodes · 479 edges · 16 communities (15 shown, 1 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 13 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Architecture Overview
- Backend Dependencies
- Query Routes & Env
- Docker Compose
- Frontend Dev Tooling
- React App UI
- Database MCP Server
- Azure OpenAI Service
- Frontend App TSConfig
- Node TSConfig
- OCR Service
- Backend TSConfig
- Webpage Fetch Service
- Oxlint Config
- Root Package Deps
- Frontend TSConfig

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 18 edges
2. `compilerOptions` - 15 edges
3. `createDatabaseMcpServer()` - 10 edges
4. `compilerOptions` - 10 edges
5. `App()` - 10 edges
6. `Backend API (Node.js, Express)` - 9 edges
7. `scopeQueryToCompany()` - 8 edges
8. `planOverallQuestion()` - 8 edges
9. `typesense` - 8 edges
10. `maskBankDetails()` - 7 edges

## Surprising Connections (you probably didn't know these)
- `Express backend :4000` --semantically_similar_to--> `Backend API (Node.js, Express)`  [INFERRED] [semantically similar]
  architecture.drawio.png → README.md
- `Configured webpage fetch (rates source)` --semantically_similar_to--> `Configured payment rates API`  [INFERRED] [semantically similar]
  docs/query-flowgraph.md → README.md
- `PaddleOCR service host :8001` --semantically_similar_to--> `OCR service (FastAPI, PaddleOCR, PyMuPDF)`  [INFERRED] [semantically similar]
  architecture.drawio.png → README.md
- `Receipt OCR service` --semantically_similar_to--> `OCR service (FastAPI, PaddleOCR, PyMuPDF)`  [INFERRED] [semantically similar]
  ocr_service/README.md → README.md
- `Query flowgraph (POST /api/query/:companyId)` --semantically_similar_to--> `Ask a financial question workflow`  [INFERRED] [semantically similar]
  docs/query-flowgraph.md → README.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Receipt upload pipeline** — readme_upload_receipt_workflow_entity, readme_ocr_service_entity, readme_azure_openai_entity, readme_postgresql_entity [INFERRED 0.85]
- **Question query pipeline** — backend_src_routes_query_routes, backend_src_mcp_mcp_client, backend_src_mcp_database_server, backend_src_services_azure_openai_service, backend_src_services_database_service [INFERRED 0.85]
- **Docker Compose deployment** — architecture_drawio_nginx_entity, architecture_drawio_express_entity, architecture_drawio_typesense_entity [INFERRED 0.85]

## Communities (16 total, 1 thin omitted)

### Community 0 - "Architecture Overview"
Cohesion: 0.05
Nodes (41): Architecture diagram, Azure OpenAI, Docker Compose boundary, Database and web query tool (MCP in-memory client/server), Express backend :4000, Nginx web server, PaddleOCR service host :8001, External PostgreSQL (+33 more)

### Community 1 - "Backend Dependencies"
Cohesion: 0.06
Nodes (41): author, dependencies, dotenv@^18.0.10, express@^5.3.0, @langchain/core@^1.5.1, @langchain/openai@^1.8.5, @modelcontextprotocol/client@^2.4.0, @modelcontextprotocol/server@^2.4.0 (+33 more)

### Community 2 - "Query Routes & Env"
Cohesion: 0.08
Nodes (26): env, companyExists(), PendingDemoPayment, pendingDemoPayments, queryRouter, sendDemoPaymentReply(), app, startServer() (+18 more)

### Community 3 - "Docker Compose"
Cohesion: 0.06
Nodes (38): build, condition, depends_on, env_file, environment, extra_hosts, healthcheck, context (+30 more)

### Community 4 - "Frontend Dev Tooling"
Cohesion: 0.10
Nodes (26): devDependencies, oxlint@^1.90.0, @types/express@^5.0.6, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0, typescript@~7.0.2, vite@^8.3.6 (+18 more)

### Community 5 - "React App UI"
Cohesion: 0.10
Nodes (13): dependencies, express@^5.3.0, react@^19.3.1, react-dom@^19.3.1, express, AnswerContent(), App(), Company (+5 more)

### Community 6 - "Database MCP Server"
Cohesion: 0.16
Nodes (18): createDatabaseMcpServer(), escapeRegExp(), findMatchingParen(), findTopLevelKeyword(), qualifyBareId(), scopeQueryToCompany(), askDatabaseAndWebThroughMcp(), client (+10 more)

### Community 7 - "Azure OpenAI Service"
Cohesion: 0.16
Nodes (19): azureOpenAiBaseUrl(), azureOpenAiChat(), AzureOpenAiMessage, createAzureOpenAiModel(), demoPaymentFields, DemoPaymentRequest, extractDemoPaymentRequest(), extractReceiptDetails() (+11 more)

### Community 8 - "Frontend App TSConfig"
Cohesion: 0.10
Nodes (19): compilerOptions, allowArbitraryExtensions, allowImportingTsExtensions, erasableSyntaxOnly, jsx, lib, module, moduleDetection (+11 more)

### Community 9 - "Node TSConfig"
Cohesion: 0.12
Nodes (16): compilerOptions, allowImportingTsExtensions, erasableSyntaxOnly, lib, module, moduleDetection, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 10 - "OCR Service"
Cohesion: 0.15
Nodes (3): health(), lifespan(), recognize_pdf()

### Community 11 - "Backend TSConfig"
Cohesion: 0.17
Nodes (11): compilerOptions, esModuleInterop, module, moduleResolution, outDir, rootDir, skipLibCheck, strict (+3 more)

### Community 12 - "Webpage Fetch Service"
Cohesion: 0.33
Nodes (8): decodeEntities(), extractReadableText(), extractTitle(), fetchConfiguredWebpage(), fetchWebpage(), isPrivateAddress(), readLimitedBody(), validatePublicUrl()

### Community 13 - "Oxlint Config"
Cohesion: 0.33
Nodes (5): plugins, rules, react/only-export-components, react/rules-of-hooks, $schema

### Community 14 - "Root Package Deps"
Cohesion: 0.47
Nodes (5): dependencies, @langchain/core@^1.5.1, @langchain/openai@^1.8.5, @langchain/core, @langchain/openai

## Ambiguous Edges - Review These
- `Azure OpenAI` → `Qwen receipt extraction model (OpenRouter, RECEIPT_QWEN_MODEL)`  [AMBIGUOUS]
  ocr_service/README.md · relation: conceptually_related_to

## Knowledge Gaps
- **16 isolated node(s):** `Demo payment flow with temporary OTP`, `Environment variables (DATABASE_URL, AZURE_OPENAI_*, TYPESENSE_*, PADDLEOCR_URL)`, `Nginx on port 8080 proxying /api`, `typesense-data Docker volume`, `chat_assist history table` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 161 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Configured webpage fetch (rates source)` connect `Architecture Overview` to `Database MCP Server`?**
  _High betweenness centrality (0.081) - this node is a cross-community bridge._
- **What connects `Demo payment flow with temporary OTP`, `Environment variables (DATABASE_URL, AZURE_OPENAI_*, TYPESENSE_*, PADDLEOCR_URL)`, `Nginx on port 8080 proxying /api` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Architecture Overview` be split into smaller, more focused modules?**
  _Cohesion score 0.051515151515151514 - nodes in this community are weakly interconnected._
- **Should `Backend Dependencies` be split into smaller, more focused modules?**
  _Cohesion score 0.0627177700348432 - nodes in this community are weakly interconnected._
- **Should `Query Routes & Env` be split into smaller, more focused modules?**
  _Cohesion score 0.08367071524966262 - nodes in this community are weakly interconnected._
- **Should `Docker Compose` be split into smaller, more focused modules?**
  _Cohesion score 0.0553306342780027 - nodes in this community are weakly interconnected._

### Low-confidence Hints
_AMBIGUOUS edges — the extractor was unsure. Verify before acting on these._

- **What is the exact relationship between `Azure OpenAI` and `Qwen receipt extraction model (OpenRouter, RECEIPT_QWEN_MODEL)`?**
  _Edge tagged AMBIGUOUS (relation: conceptually_related_to) - confidence is low._