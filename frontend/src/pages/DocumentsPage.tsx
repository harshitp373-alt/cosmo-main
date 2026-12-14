import { useCallback, useState, type FormEvent } from "react";
import { askDocument, deletePdf, downloadPdf, getDocuments, searchDocuments, uploadPdf, type DocumentAiResponse, type DocumentSearchResult, type UserDocument } from "../api/documents";
import { useAuth } from "../hooks/useAuth";
import { AsyncView } from "../components/AsyncView";
import { EmptyState, GlassCard } from "../components/ui";
import { useAsync } from "../hooks/useAsync";

function formatBytes(size: number): string {
  return size < 1024 * 1024 ? `${Math.ceil(size / 1024)} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function SearchResults({ results }: { results: DocumentSearchResult[] }) {
  if (results.length === 0) return <EmptyState title="No matching text found." hint="Try another word or phrase." />;
  return (
    <ul className="mt-4 space-y-3">
      {results.map((result) => (
        <li key={result.document_id} className="rounded-xl bg-white/60 p-4">
          <p className="font-semibold">{result.title}</p>
          <p className="mt-1 text-xs text-navy-500">{result.filename}</p>
          <p className="mt-2 text-sm leading-6">{result.snippet}</p>
        </li>
      ))}
    </ul>
  );
}

export function DocumentsPage() {
  const { user } = useAuth();
  const [revision, setRevision] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<DocumentSearchResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiResults, setAiResults] = useState<Record<string, DocumentAiResponse>>({});
  const state = useAsync(() => getDocuments(), [revision]);

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await uploadPdf(file, title.trim() || file.name.replace(/\.pdf$/i, ""));
      setFile(null);
      setTitle("");
      const input = window.document.getElementById("pdf-file") as HTMLInputElement | null;
      if (input) input.value = "";
      setRevision((value) => value + 1);
      setMatches(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const runSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await searchDocuments(query);
      setMatches(response.results);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Document search failed.");
    } finally {
      setBusy(false);
    }
  };

  const remove = useCallback(async (document: UserDocument) => {
    setBusy(true);
    setError(null);
    try {
      await deletePdf(document.id);
      setRevision((value) => value + 1);
      setMatches(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }, []);

  const download = async (document: UserDocument) => {
    setError(null);
    try { await downloadPdf(document); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Download failed."); }
  };

  const runDocumentAI = async (id: string, action: "ask" | "summarize", question = "") => {
    setAiBusy(id);
    setError(null);
    try {
      const result = await askDocument(id, action, question);
      setAiResults((current) => ({ ...current, [id]: result }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Document AI request failed.");
    } finally {
      setAiBusy(null);
    }
  };

  return (
    <div className="container-cosmos max-w-5xl py-10">
      <p className="eyebrow">Private library</p>
      <h1 className="mt-1 text-3xl font-semibold">Your documents</h1>
      <p className="mt-2 text-sm text-navy-500">PDFs you upload are private to {user?.email ?? "your account"}. Text is indexed for full-text search.</p>

      <GlassCard className="mt-7 p-5">
        <h2 className="text-lg font-semibold">Add a PDF</h2>
        <form onSubmit={(event) => void upload(event)} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="block text-sm font-medium" htmlFor="pdf-file">PDF file
            <input id="pdf-file" type="file" accept="application/pdf,.pdf" required onChange={(event) => { setFile(event.target.files?.[0] ?? null); setTitle(event.target.files?.[0]?.name.replace(/\.pdf$/i, "") ?? ""); }} className="mt-1 block w-full text-sm file:mr-3 file:rounded-full file:border-0 file:bg-lavender-100 file:px-3 file:py-2" />
          </label>
          <label className="block text-sm font-medium" htmlFor="pdf-title">Title
            <input id="pdf-title" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-lavender-200 bg-white/70 px-3" />
          </label>
          <button type="submit" disabled={busy || !file} className="h-10 rounded-full bg-violet-500 px-5 text-sm font-medium text-white disabled:opacity-50">{busy ? "Working..." : "Upload and index"}</button>
        </form>
        <p className="mt-3 text-xs text-navy-500">Up to 20 MB and 500 pages. Searchable text PDFs only; scanned image PDFs need OCR, which is not enabled.</p>
      </GlassCard>

      <GlassCard className="mt-5 p-5">
        <h2 className="text-lg font-semibold">Search your PDFs</h2>
        <form onSubmit={(event) => void runSearch(event)} className="mt-3 flex gap-2">
          <label htmlFor="document-query" className="sr-only">Search your PDFs</label>
          <input id="document-query" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={500} required className="h-11 min-w-0 flex-1 rounded-xl border border-lavender-200 bg-white/70 px-3" placeholder="Search text from your documents" />
          <button type="submit" disabled={busy} className="rounded-full border border-lavender-200 px-4 text-sm font-medium disabled:opacity-50">Search</button>
        </form>
        {matches && <SearchResults results={matches} />}
      </GlassCard>

      {error && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</p>}

      <section className="mt-8">
        <h2 className="mb-4 text-xl font-semibold">Library</h2>
        <AsyncView state={state} loading="Loading your documents...">
          {(library) => library.items.length === 0 ? <EmptyState title="No documents yet." hint="Upload a text-based PDF to add it to your private library." /> : (
            <ul className="space-y-3">
              {library.items.map((document) => (
                <li key={document.id}>
                  <GlassCard className="flex flex-wrap items-center justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{document.title}</p>
                      <p className="mt-1 text-xs text-navy-500">{document.filename} · {document.page_count} pages · {formatBytes(document.file_size)}</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy} onClick={() => void download(document)} className="rounded-full border border-lavender-200 px-3 py-1.5 text-sm">Download</button>
                      <button type="button" disabled={busy} onClick={() => void remove(document)} className="rounded-full border border-red-200 px-3 py-1.5 text-sm text-red-700">Delete</button>
                    </div>
                    <div className="w-full border-t border-lavender-100 pt-3">
                      <button type="button" disabled={aiBusy === document.id} onClick={() => void runDocumentAI(document.id, "summarize")} className="rounded-full border border-lavender-200 px-3 py-1.5 text-sm disabled:opacity-50">{aiBusy === document.id ? "Working..." : "AI summary"}</button>
                      <form className="mt-2 flex gap-2" onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); void runDocumentAI(document.id, "ask", String(data.get("question") ?? "")); }}>
                        <label className="sr-only" htmlFor={`doc-question-${document.id}`}>Ask about {document.title}</label>
                        <input id={`doc-question-${document.id}`} name="question" required maxLength={1000} placeholder="Ask about this PDF" className="h-9 min-w-0 flex-1 rounded-lg border border-lavender-200 px-3 text-sm" />
                        <button type="submit" disabled={aiBusy === document.id} className="rounded-full border border-lavender-200 px-3 text-sm">Ask</button>
                      </form>
                      {aiResults[document.id] && <div className="mt-3 rounded-lg bg-lavender-50 p-3 text-sm"><p>{aiResults[document.id].answer}</p><p className="mt-2 text-xs text-navy-500">Provider: {aiResults[document.id].provider}. Sources: {aiResults[document.id].sources.map((source) => `chunk ${source.chunk_index + 1}`).join(", ") || "none"}</p></div>}
                    </div>
                  </GlassCard>
                </li>
              ))}
            </ul>
          )}
        </AsyncView>
      </section>
    </div>
  );
}
