# Run with Docker Compose

The frontend is served by Nginx on port 8080 by default. Nginx forwards `/api` requests to the backend container. Compose also runs Typesense with persistent storage. PostgreSQL remains an external dependency; this Compose setup does not create a database.

1. Set `DATABASE_URL` and `OPENROUTER_API_KEY` in `backend/src/.env`, which Compose loads for the backend container.
2. Set the Typesense API key to the same value for both containers if changing it; the default is `5002`, matching the backend's current local default. Compose connects the backend to Typesense at `http://typesense:8108`.
3. If PostgreSQL runs on the host computer, use `host.docker.internal` in its `DATABASE_URL`. For a remote database, use its reachable hostname instead.
4. From the project root, run:

   ```sh
   docker compose up --build
   ```

5. Open `http://localhost:8080`. Stop the services with `Ctrl+C`, or run `docker compose down` in another terminal.

The backend creates its history tables, including `chat_assist`, during startup. Typesense data is kept in the `typesense-data` Docker volume. Keep `backend/src/.env` local and do not commit credentials.
