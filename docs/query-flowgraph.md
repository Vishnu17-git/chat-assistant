# Query flowgraph

This graph follows a standard question submitted to `POST /api/query/:companyId`. Receipt uploads and the separate demo payment flow are outside its scope.

```mermaid
flowchart TD
    A[Browser submits question and company ID] --> B{Question valid?}
    B -- No --> B1[Return 400]
    B -- Yes --> C[Look up selected company]
    C --> D{Company exists and is allowed?}
    D -- No --> D1[Return 404 or 403]
    D -- Yes --> E[Add selected company name to question]
    E --> F[Azure OpenAI MCP client lists available tools]
    F --> G[Azure OpenAI selects an MCP tool]
    G --> H[MCP client calls selected tool with backend company ID]
    H --> I[Typesense: expand synonyms]
    I --> J[Azure OpenAI: select relevant tables]
    J --> K[Azure OpenAI: classify relevance and sources; generate SQL]
    K --> L{Relevant request with valid plan?}
    L -- No --> L1[Return irrelevant question error]
    L -- Yes --> M{Requested sources}

    M -- Database --> N[Scope generated SELECT to company ID]
    N --> O[PostgreSQL read-only transaction; 5-second statement timeout]
    O --> P[Mask sensitive bank details]
    P --> Q[Return rows; answer text may be empty]

    M -- Webpage --> R[Fetch configured webpage]
    R --> S[Azure OpenAI generates answer from webpage]

    M -- Database and webpage --> N
    N --> O
    O --> P
    P --> T[Fetch configured webpage]
    T --> U[Azure OpenAI generates webpage answer; database rows returned separately]

    Q --> V[Normalize result and return through MCP]
    S --> V
    U --> V
    V --> W[Save search history in PostgreSQL]
    W --> X{History save succeeded?}
    X -- Yes --> Y[Return answer, rows if any, and history entry]
    X -- No --> Z[Return query result with historySaved false]

    K -. Planning, Azure, or SQL failure .-> AA[Map error to HTTP response]
    O -. Query failure .-> AA
    R -. Webpage-only fetch failure .-> AA
    T -. Dual-source fetch failure .-> AB[Continue with database rows]
    AB --> U
```

## Main components

- `backend/src/routes/query_routes.ts` validates the request, verifies the company, calls MCP, and saves query history.
- `backend/src/mcp/mcp_client.ts` discovers MCP tools, lets Azure OpenAI choose one, adds the trusted company ID, and normalizes the result.
- `backend/src/mcp/database_server.ts` plans the query, enforces company scope, retrieves sources, masks bank details, and assembles the response.
- `backend/src/services/azure_openai_service.ts` expands and classifies questions, generates SQL, and writes webpage-based answers.
- `backend/src/services/database_service.ts` runs database reads in a read-only transaction and persists query history.

For combined database and webpage requests, a webpage fetch failure is logged and the flow continues using the database rows. The answer-generation instruction returns webpage/rate information as the answer, with database rows supplied separately.
