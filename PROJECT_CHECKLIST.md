# COSMOS project audit and completion checklist

## Phase 1 — Audit

- [x] Inspect frontend, backend, tests, dependency files, JSON data, and environment configuration.
- [x] Confirm application entry points: `backend/app/main.py` (`app.main:app`) and `frontend/src/main.tsx`.
- [x] Confirm existing API groups: papers, search, recommendations, graph, trends, opportunities, assistant, and health.
- [x] Confirm the frontend directly calls `VITE_API_URL`; Vite has no API proxy. `frontend/.env.api` selects API mode and targets port 8020.
- [x] Confirm bundled paper records are marked synthetic; `sample_export.csv` is not a production data source.
- [x] Record that browser rendering and DevTools network inspection are unavailable here.

## Phase 2 — Backend

- [x] Preserve existing paper corpus and search algorithms.
- [x] Add SQLite account/session/document metadata and FTS5 document index without rewriting corpus storage.
- [x] Add registration/login/logout/current-session endpoints with salted password hashes and revocable HttpOnly sessions.
- [x] Add authenticated PDF upload, extraction, indexing, listing, search, download, delete, ownership checks, and size/page/text bounds.
- [x] Configure credentialed CORS for localhost development origins.
- [x] Full backend suite: 32 passed; one Starlette deprecation warning.
- [x] Live alternate-port checks: health, corpus search (460 matches for `space telescope`), CORS preflight, registration, session lookup, logout, and invalidated-session 401.
- [ ] Configured port 8020 is served by an older process without the new `/auth/me` route. Restart that process to use the current code.

## Phase 3 — Frontend

- [x] Preserve existing page layout and API adapter; add account and authenticated private document flows.
- [x] Fix auth-context casing collision and keep provider/hook exports separate.
- [x] Frontend ESLint passes without warnings.
- [x] TypeScript and Vite production build pass (69 modules).
- [x] Live Vite API-mode module at alternate port showed `VITE_DATA_MODE=api`, `VITE_API_URL=http://localhost:8021`, and credentialed fetch.
- [ ] Existing port 5173 process is in development mode, not API mode. Restart it to load `--mode api` and current source.
- [ ] Browser visual rendering and responsive behavior not tested.

## Phase 4 — AI and search

- [x] Keep existing TF-IDF + truncated-SVD paper retrieval and test suite.
- [x] Verify live search returns actual corpus results.
- [x] Default assistant provider is explicitly extractive and corpus-grounded; configurable server-side Anthropic, OpenAI, and Gemini REST clients report absent keys clearly.
- [x] Add AI status, paper comparison, and private-PDF summary/Q&A endpoints; frontend exposes comparison and document actions.
- [ ] Hosted model generation remains unavailable until an API key is configured.
- [x] Uploaded PDF text uses SQLite FTS5 search; it is lexical full-text retrieval, not semantic embedding search.

## Phase 5 — Papers and documents

- [x] Keep existing papers and their filters/details intact.
- [x] Validate PDF signature, size, page count, extracted text limits, and per-user ownership.
- [x] Store files separately from SQLite metadata; test upload/index/search/download/delete and invalid/scanned PDFs.
- [ ] OCR for scanned image PDFs is not implemented.

## Phase 6 — Database and authentication

- [x] Add non-destructive SQLite schema initialization and per-operation connection cleanup.
- [x] Add password hashing, registration validation, login, logout, session expiry, cookie configuration, and auth tests.
- [x] Tests isolate user data in temporary stores; no production database/corpus was modified.
- [ ] Production deployment still needs HTTPS with `COSMOS_COOKIE_SECURE=true`, restricted CORS origins, backups, and operational rate limiting.

## Phase 7 — Verification

- [x] Backend pytest suite: 32 passed.
- [x] Frontend lint: passed.
- [x] Frontend production build: passed.
- [x] Alternate-port live API and frontend module checks: passed.
- [ ] Real browser interaction and visual/responsive checks unavailable in this environment.
- [ ] Port 8020/5173 must be restarted by the operator because the existing processes are stale/wrong mode; they were not terminated.

## Phase 8 — Delivery

- [x] Add root README with setup, configuration, limitations, and test commands.
- [x] Add safe `.env.example` placeholders.
- [x] Add `start_cosmos.ps1` to start/reuse services while refusing to kill existing processes or accept stale/wrong-mode services.
- [x] Maintain this verification checklist.
