# COSMOS

COSMOS is a React/TypeScript research discovery interface backed by a FastAPI service. The existing paper corpus and retrieval endpoints are JSON-backed; accounts and uploaded PDF documents use a local SQLite database.

## Requirements

- Windows PowerShell 5.1 or PowerShell 7
- Python 3.10 or newer
- Node.js and npm

## Start the application

From this directory, run:

```powershell
.\start_cosmos.ps1
```

The script uses backend port 8020 and frontend port 5173. It reuses a compatible running service and refuses to stop or replace an unrelated/stale process. If the API on 8020 responds to `/health` but does not have the current `/auth/me` route, stop that old COSMOS process yourself and run the script again. The Vite server loads `frontend/.env.api`, which selects the API data source and points to `http://localhost:8020`.

To stop services started in the current PowerShell window, press Ctrl+C. The script does not terminate services it found already running.

## First-time setup

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Set-Location frontend
npm install
Set-Location ..
```

Copy `.env.example` to `.env` if you need to change database/storage locations, allowed browser origins, or cookie settings. The backend reads these settings from the process environment; the startup script loads `.env` when present. Never put secrets in frontend environment files because Vite exposes them to the browser.

## Data and features

- Paper discovery, paper details, recommendations, graph, trends, opportunities, and search use the existing bundled JSON corpus. The current bundled dataset is marked synthetic and should not be treated as a production scientific catalog.
- The assistant defaults to citation-backed extractive answers. Set `LLM_PROVIDER` to `anthropic`, `openai`, or `gemini`, set its matching backend-only API key, and optionally set `LLM_MODEL` to enable hosted generation. `/assistant/status` reports missing keys. No provider keys are included in the frontend or `.env.example`.
- Registration, login, logout, and current-session routes are provided by the backend. Passwords are salted and hashed; sessions are stored in SQLite and sent in an HttpOnly cookie.
- Authenticated users can upload text-based PDFs, search their extracted text, download their own files, delete them, and ask for cited summaries/Q&A when a hosted provider is configured. Scanned PDFs requiring OCR are not supported. Uploads are capped at 20 MB, 500 pages, and 2 million extracted characters.
- Paper comparison is available from the assistant page (enter 2–4 paper IDs) and requires a configured hosted provider. Paper discovery continues to work without one using the existing TF-IDF/SVD retrieval.
- The default database is `backend/data/cosmos.sqlite3`; document files are stored under `backend/data/documents`. Back up both if you need to preserve accounts and uploads.

## Verify

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m pytest -q
Set-Location ..\frontend
npm run lint
npm run build
Set-Location ..
.\test_all.ps1
```

The automated backend suite includes auth and PDF upload/search ownership checks. Browser rendering, responsive layout, and DevTools network inspection require a real browser and are not covered by these commands.

## Configuration

See `.env.example` and `frontend/.env.api`. The frontend uses direct HTTP requests to the configured API URL; Vite does not proxy API calls. CORS must allow the exact frontend origin when credentials are used.
