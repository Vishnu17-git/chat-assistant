# Receipt OCR service

This Python service runs PaddleOCR locally. The TypeScript backend forwards uploaded receipt PDFs to it, sends recognized text to the configured Qwen model, and returns the extracted fields to the chat UI.

From this directory, activate the virtual environment created during setup and start the service:

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn main:app --host 0.0.0.0 --port 8001
```

PaddleOCR loads its model files when the service starts and may download them on first startup. The service accepts raw `application/pdf` request bodies at `POST /ocr`, up to 10 MB and 20 pages, and returns `{ "text": "...", "pages": [...] }`. `GET /health` reports service availability.

For local Node development, the backend uses `http://127.0.0.1:8001/ocr`. When the backend runs in Docker, Compose points it to the OCR service on the host at `http://host.docker.internal:8001/ocr`. Start this service on the host before uploading receipts. Set `RECEIPT_QWEN_MODEL` in `backend/src/.env` to override the default OpenRouter model ID (`qwen/qwen3.5-9b`).

To run the OCR service on the host from this directory:

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn main:app --host 0.0.0.0 --port 8001
```

Then start the rest of the app in Docker from the project root:

```powershell
docker compose up --build
```
