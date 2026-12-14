"""Private PDF upload, extraction, retrieval, and per-user full-text search."""

import hashlib
import io
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pypdf import PdfReader
from pypdf.errors import PdfReadError
from pydantic import BaseModel

from app.auth import current_user, _check_origin
from app.database import connect, document_dir
from app import assistant

router = APIRouter(prefix="/documents", tags=["documents"])
MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_PDF_PAGES = 500
MAX_EXTRACTED_CHARACTERS = 2_000_000
CHUNK_SIZE = 1200
CHUNK_OVERLAP = 180
SEARCH_TERM = re.compile(r"[\w-]+", re.UNICODE)


class DocumentAssistantRequest(BaseModel):
    action: str
    question: str = ""


@router.post("/{document_id}/assistant")
def document_assistant(document_id: str, body: DocumentAssistantRequest, request: Request):
    user = current_user(request)
    if body.action not in {"ask", "summarize"}:
        raise HTTPException(status_code=422, detail="Action must be ask or summarize")
    if body.action == "ask" and (not body.question.strip() or len(body.question) > 1000):
        raise HTTPException(status_code=422, detail="Question must be 1-1000 characters")
    with connect() as connection:
        document = connection.execute(
            "SELECT title, original_filename FROM documents WHERE id = ? AND owner_id = ?",
            (document_id, user["id"]),
        ).fetchone()
        chunks = connection.execute(
            "SELECT chunk_index, text FROM document_chunks WHERE document_id = ? AND owner_id = ? ORDER BY chunk_index LIMIT 32",
            (document_id, user["id"]),
        ).fetchall()
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found")
    provider = assistant.PROVIDER
    if not isinstance(provider, assistant.RemoteProvider):
        status = assistant.provider_status()
        missing = status["missing_environment_variable"] or "LLM_PROVIDER"
        raise HTTPException(status_code=503, detail=f"PDF AI requires a configured hosted provider. Set {missing} and select anthropic, openai, or gemini.")
    if not chunks:
        raise HTTPException(status_code=422, detail="No extracted document text is available")
    sources = [(index + 1, row["text"]) for index, row in enumerate(chunks)]
    context = "\n\n".join(f"[{n}] {text}" for n, text in sources)
    task = ("Summarize the document's main claims and methods in concise bullets, citing each bullet."
            if body.action == "summarize" else f"Answer this question using only the document: {body.question.strip()}")
    try:
        raw = provider.generate_prompt(f"Document: {document['title']} ({document['original_filename']})\n\n{context}\n\n{task}")
    except Exception as error:
        raise HTTPException(status_code=502, detail=f"AI provider request failed ({type(error).__name__}).") from error
    answer, cited, grounding = assistant.verify_citations(raw, len(sources))
    if not cited:
        raise HTTPException(status_code=502, detail="AI provider returned no verifiable document citations.")
    return {"action": body.action, "answer": answer, "cited": cited,
            "sources": [{"citation": n, "chunk_index": chunks[n - 1]["chunk_index"]} for n in cited],
            "grounding": grounding, "provider": provider.name}


def _chunks(text: str) -> list[str]:
    chunks = []
    start = 0
    while start < len(text):
        end = min(start + CHUNK_SIZE, len(text))
        if end < len(text):
            boundary = text.rfind(" ", start + CHUNK_SIZE // 2, end)
            if boundary > start:
                end = boundary
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        if end == len(text):
            break
        start = max(start + 1, end - CHUNK_OVERLAP)
    return chunks


def _extract_pdf(data: bytes) -> tuple[int, list[str]]:
    if b"%PDF-" not in data[:1024]:
        raise HTTPException(status_code=415, detail="The uploaded file is not a PDF")
    try:
        reader = PdfReader(io.BytesIO(data), strict=False)
        if reader.is_encrypted:
            raise HTTPException(status_code=422, detail="Password-protected PDFs are not supported")
        page_count = len(reader.pages)
        if page_count == 0:
            raise HTTPException(status_code=422, detail="The PDF contains no pages")
        if page_count > MAX_PDF_PAGES:
            raise HTTPException(status_code=413, detail=f"PDFs are limited to {MAX_PDF_PAGES} pages")
        text_parts = []
        total_characters = 0
        for page in reader.pages:
            page_text = page.extract_text() or ""
            total_characters += len(page_text)
            if total_characters > MAX_EXTRACTED_CHARACTERS:
                raise HTTPException(status_code=413, detail="Extracted PDF text exceeds the 2 MB processing limit")
            if page_text.strip():
                text_parts.append(page_text.strip())
    except HTTPException:
        raise
    except (PdfReadError, ValueError, OSError, KeyError) as error:
        raise HTTPException(status_code=422, detail="The PDF could not be read") from error

    text = "\n\n".join(text_parts)
    if not text:
        raise HTTPException(
            status_code=422,
            detail="No selectable text was found. Scanned/image-only PDFs are not supported yet.",
        )
    return page_count, _chunks(text)


def _public_document(row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "filename": row["original_filename"],
        "file_size": row["file_size"],
        "page_count": row["page_count"],
        "created_at": datetime.fromtimestamp(row["created_at"], tz=timezone.utc).isoformat(),
    }


@router.post("", status_code=201)
async def upload_document(request: Request, title: str = ""):
    user = current_user(request)
    _check_origin(request)
    if request.headers.get("content-type", "").split(";", 1)[0].strip().lower() != "application/pdf":
        raise HTTPException(status_code=415, detail="Send the PDF bytes with Content-Type: application/pdf")

    data = bytearray()
    async for block in request.stream():
        data.extend(block)
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(status_code=413, detail="PDF uploads are limited to 20 MB")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded PDF is empty")

    original_filename = request.headers.get("x-filename", "document.pdf")
    original_filename = Path(original_filename.replace("\\", "/")).name[:255] or "document.pdf"
    safe_title = (title.strip() or original_filename.removesuffix(".pdf")).strip()[:200]
    if not safe_title:
        safe_title = "Untitled document"

    file_bytes = bytes(data)
    sha256 = hashlib.sha256(file_bytes).hexdigest()
    with connect() as connection:
        duplicate = connection.execute(
            "SELECT id FROM documents WHERE owner_id = ? AND sha256 = ?",
            (user["id"], sha256),
        ).fetchone()
    if duplicate:
        raise HTTPException(status_code=409, detail="This PDF is already in your library")

    page_count, chunks = _extract_pdf(file_bytes)
    document_id = str(uuid.uuid4())
    storage_key = f"{document_id}.pdf"
    storage_root = document_dir()
    storage_root.mkdir(parents=True, exist_ok=True)
    path = storage_root / storage_key
    temporary_path = storage_root / f".{document_id}.part"
    temporary_path.write_bytes(file_bytes)
    temporary_path.replace(path)

    import time

    created_at = int(time.time())
    try:
        with connect() as connection:
            connection.execute(
                """INSERT INTO documents
                   (id, owner_id, title, original_filename, storage_key, sha256, file_size, page_count, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (document_id, user["id"], safe_title, original_filename, storage_key, sha256, len(file_bytes), page_count, created_at),
            )
            for index, chunk in enumerate(chunks):
                cursor = connection.execute(
                    "INSERT INTO document_chunks(document_id, owner_id, chunk_index, text) VALUES (?, ?, ?, ?)",
                    (document_id, user["id"], index, chunk),
                )
                connection.execute(
                    "INSERT INTO document_chunks_fts(rowid, text, document_id, owner_id) VALUES (?, ?, ?, ?)",
                    (cursor.lastrowid, chunk, document_id, user["id"]),
                )
            row = connection.execute("SELECT * FROM documents WHERE id = ?", (document_id,)).fetchone()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return _public_document(row)


@router.get("")
def list_documents(request: Request):
    user = current_user(request)
    with connect() as connection:
        rows = connection.execute(
            "SELECT * FROM documents WHERE owner_id = ? ORDER BY created_at DESC, id",
            (user["id"],),
        ).fetchall()
    return {"items": [_public_document(row) for row in rows], "total": len(rows)}


@router.get("/search")
def search_documents(request: Request, q: str):
    user = current_user(request)
    query = q.strip()
    if not query or len(query) > 500:
        raise HTTPException(status_code=422, detail="Search text must be 1-500 characters")
    terms = SEARCH_TERM.findall(query)
    if not terms:
        raise HTTPException(status_code=422, detail="Search text must include letters or numbers")
    match_query = " OR ".join(f'"{term.replace(chr(34), chr(34) * 2)}"' for term in terms[:30])
    with connect() as connection:
        rows = connection.execute(
            """SELECT documents.id AS document_id, documents.title, documents.original_filename,
                      snippet(document_chunks_fts, 0, '', '', ' … ', 18) AS snippet,
                      bm25(document_chunks_fts) AS rank
               FROM document_chunks_fts
               JOIN documents ON documents.id = document_chunks_fts.document_id
               WHERE document_chunks_fts MATCH ? AND document_chunks_fts.owner_id = ?
               ORDER BY rank LIMIT 50""",
            (match_query, user["id"]),
        ).fetchall()
    results = []
    seen = set()
    for row in rows:
        if row["document_id"] not in seen:
            seen.add(row["document_id"])
            results.append({
                "document_id": row["document_id"],
                "title": row["title"],
                "filename": row["original_filename"],
                "snippet": row["snippet"],
            })
        if len(results) == 20:
            break
    return {"query": query, "results": results, "total": len(results)}


@router.get("/{document_id}/file")
def download_document(document_id: str, request: Request):
    user = current_user(request)
    with connect() as connection:
        row = connection.execute(
            "SELECT storage_key, original_filename FROM documents WHERE id = ? AND owner_id = ?",
            (document_id, user["id"]),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Document not found")
    path = document_dir() / row["storage_key"]
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Stored PDF is missing")
    safe_filename = quote(row["original_filename"])
    return FileResponse(path, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename*=UTF-8''{safe_filename}"})


@router.delete("/{document_id}", status_code=204)
def delete_document(document_id: str, request: Request):
    user = current_user(request)
    _check_origin(request)
    with connect() as connection:
        row = connection.execute(
            "SELECT storage_key FROM documents WHERE id = ? AND owner_id = ?",
            (document_id, user["id"]),
        ).fetchone()
        if row is None:
            raise HTTPException(status_code=404, detail="Document not found")
        connection.execute("DELETE FROM document_chunks_fts WHERE document_id = ? AND owner_id = ?", (document_id, user["id"]))
        connection.execute("DELETE FROM documents WHERE id = ? AND owner_id = ?", (document_id, user["id"]))
    (document_dir() / row["storage_key"]).unlink(missing_ok=True)
    return Response(status_code=204)

