from io import BytesIO

from fastapi.testclient import TestClient
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.main import app


def _text_pdf(text: str) -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=300, height=300)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
    })
    stream = DecodedStreamObject()
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream.set_data(f"BT /F1 12 Tf 50 250 Td ({escaped}) Tj ET".encode("ascii"))
    page[NameObject("/Contents")] = stream
    buffer = BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def _register(client, email: str):
    response = client.post("/auth/register", json={"email": email, "password": "a sufficiently long password"})
    assert response.status_code == 201
    return response.json()["user"]["id"]


def test_pdf_upload_index_search_download_delete_and_user_isolation(isolated_storage):
    pdf = _text_pdf("COSMOS quantum propulsion document indexing integration test")
    assert "quantum propulsion" in PdfReader(BytesIO(pdf)).pages[0].extract_text()

    with TestClient(app) as owner, TestClient(app) as other:
        owner_id = _register(owner, "owner@example.org")
        upload = owner.post(
            "/documents?title=Quantum%20propulsion",
            content=pdf,
            headers={"Content-Type": "application/pdf", "X-Filename": "propulsion paper.pdf"},
        )
        assert upload.status_code == 201, upload.text
        document = upload.json()
        assert document["page_count"] == 1 and document["filename"] == "propulsion paper.pdf"

        listed = owner.get("/documents").json()
        assert listed["total"] == 1 and listed["items"][0]["id"] == document["id"]
        results = owner.get("/documents/search", params={"q": "quantum propulsion"})
        assert results.status_code == 200 and results.json()["results"][0]["document_id"] == document["id"]
        downloaded = owner.get(f"/documents/{document['id']}/file")
        assert downloaded.status_code == 200 and downloaded.content == pdf
        assert owner.post(
            "/documents",
            content=pdf,
            headers={"Content-Type": "application/pdf", "X-Filename": "duplicate.pdf"},
        ).status_code == 409

        other_id = _register(other, "other@example.org")
        assert other_id != owner_id
        assert other.get("/documents").json()["total"] == 0
        assert other.get(f"/documents/{document['id']}/file").status_code == 404
        assert other.delete(f"/documents/{document['id']}").status_code == 404

        assert owner.delete(f"/documents/{document['id']}").status_code == 204
        assert owner.get("/documents").json()["total"] == 0
        assert owner.get("/documents/search", params={"q": "quantum"}).json()["total"] == 0


def test_pdf_upload_rejects_unauthenticated_invalid_and_unextractable_files(isolated_storage):
    with TestClient(app) as client:
        assert client.post("/documents", content=b"", headers={"Content-Type": "application/pdf"}).status_code == 401
        _register(client, "pdf@example.org")
        assert client.post("/documents", content=b"not a pdf", headers={"Content-Type": "application/pdf"}).status_code == 415


def test_document_ai_reports_unconfigured_provider(isolated_storage, monkeypatch):
    from app import assistant

    monkeypatch.setenv("LLM_PROVIDER", "extractive")
    with TestClient(app) as client:
        _register(client, "document-ai@example.org")
        uploaded = client.post("/documents", content=_text_pdf("A spacecraft research methods abstract."),
                              headers={"Content-Type": "application/pdf"})
        assert uploaded.status_code == 201
        result = client.post(f"/documents/{uploaded.json()['id']}/assistant", json={"action": "summarize"})
        assert result.status_code == 503
        assert "hosted provider" in result.json()["detail"]
        assert client.post("/documents", content=b"%PDF-1.4 invalid", headers={"Content-Type": "application/pdf"}).status_code == 422
        assert client.post("/documents", content=b"%PDF-data", headers={"Content-Type": "application/json"}).status_code == 415


def test_document_search_validation_and_cookie_origin_check(isolated_storage):
    with TestClient(app) as client:
        _register(client, "origin@example.org")
        assert client.get("/documents/search", params={"q": "   "}).status_code == 422
        blocked = client.post(
            "/documents",
            content=b"%PDF-data",
            headers={"Content-Type": "application/pdf", "Origin": "https://attacker.example"},
        )
        assert blocked.status_code == 403
