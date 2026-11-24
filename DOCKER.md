# Run with Docker Compose

The frontend is served by Nginx on port 8080 by default. Nginx forwards `/api` requests to the backend container. Compose also runs Typesense with persistent storage. PostgreSQL remains an external dependency; this Compose setup does not create a database.

1. Set `DATABASE_URL`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_ENDPOINT`, and `AZURE_OPENAI_CHAT_DEPLOYMENT` in `backend/src/.env`, which Compose loads for the backend container. The API version defaults to `v1`.
2. Receipt OCR uses the same Azure endpoint, API key, and deployment as chat. Its request includes a receipt recognition instruction that extracts the receipt fields from PaddleOCR's text. Set the endpoint to `https://<resource-name>.openai.azure.com` and the deployment variable to the deployment name shown in Azure, not just the model family name.
3. Set the Typesense API key to the same value for both containers if changing it; the default is `5002`, matching the backend's current local default. Compose connects the backend to Typesense at `http://typesense:8108`.
4. If PostgreSQL runs on the host computer, use `host.docker.internal` in its `DATABASE_URL`. For a remote database, use its reachable hostname instead.
5. From the project root, run:

   ```sh
   docker compose up --build
   ```

6. Open `http://localhost:8080`. Stop the services with `Ctrl+C`, or run `docker compose down` in another terminal.

The backend creates its history tables, including `chat_assist`, during startup. Typesense data is kept in the `typesense-data` Docker volume. Keep `backend/src/.env` local and do not commit credentials.
