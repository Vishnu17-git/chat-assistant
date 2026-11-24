from __future__ import annotations

import os
import logging
import tempfile
from contextlib import asynccontextmanager

import fitz
from fastapi import FastAPI, HTTPException, Request
from paddleocr import PaddleOCR

MAX_PDF_BYTES = 10 * 1024 * 1024
MAX_PDF_PAGES = 20
ocr: PaddleOCR | None = None
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    global ocr
    ocr = PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        device=os.getenv("PADDLEOCR_DEVICE", "cpu"),
    )
    yield


app = FastAPI(title="Receipt OCR", lifespan=lifespan)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/ocr")
async def recognize_pdf(request: Request) -> dict[str, object]:
    file_data = await request.body()
    if not file_data or len(file_data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=400, detail="PDF must be non-empty and no larger than 10 MB.")
    if not file_data.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid PDF.")

    try:
        pdf = fitz.open(stream=file_data, filetype="pdf")
        if pdf.page_count == 0 or pdf.page_count > MAX_PDF_PAGES:
            raise HTTPException(status_code=400, detail=f"PDF must contain between 1 and {MAX_PDF_PAGES} pages.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail="The PDF could not be opened.") from exc

    try:
        # Close the temporary file before PaddleOCR/PDFium opens it by path.
        # Windows does not allow PDFium to read a file that is still held open
        # by NamedTemporaryFile's handle.
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as pdf_file:
            pdf_file.write(file_data)
            pdf_file.flush()
            pdf_path = pdf_file.name
        try:
            results = ocr.predict(pdf_path) if ocr else []
        finally:
            os.unlink(pdf_path)
        pages: list[dict[str, object]] = []
        for page_number, result in enumerate(results, start=1):
            payload = result.json
            page_data = payload.get("res", payload) if isinstance(payload, dict) else {}
            texts = page_data.get("rec_texts", []) if isinstance(page_data, dict) else []
            page_text = "\n".join(str(text).strip() for text in texts if str(text).strip())
            pages.append({"page": page_number, "text": page_text})
        full_text = "\n\n".join(page["text"] for page in pages if page["text"])
        if not full_text:
            raise HTTPException(status_code=422, detail="No readable text was found in the PDF.")
        return {"text": full_text[:30000], "pages": pages}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("PaddleOCR failed while processing uploaded PDF")
        raise HTTPException(status_code=500, detail="PaddleOCR could not process the PDF.") from exc


