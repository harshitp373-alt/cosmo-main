import { apiFetch, apiGet, apiPost } from "./http";

export interface UserDocument {
  id: string;
  title: string;
  filename: string;
  file_size: number;
  page_count: number;
  created_at: string;
}

export interface DocumentList { items: UserDocument[]; total: number }
export interface DocumentSearchResult {
  document_id: string;
  title: string;
  filename: string;
  snippet: string;
}
export interface DocumentSearchResponse { query: string; results: DocumentSearchResult[]; total: number }
export interface DocumentAiResponse { action: "ask" | "summarize"; answer: string; cited: number[]; sources: { citation: number; chunk_index: number }[]; grounding: { sentences: number; cited_sentences: number; invalid_citations: number[] }; provider: string }

export const getDocuments = () => apiGet<DocumentList>("/documents");

export const searchDocuments = (query: string) =>
  apiGet<DocumentSearchResponse>(`/documents/search?q=${encodeURIComponent(query)}`);

export const askDocument = (id: string, action: "ask" | "summarize", question = "") =>
  apiPost<DocumentAiResponse>(`/documents/${encodeURIComponent(id)}/assistant`, { action, question });

export async function uploadPdf(file: File, title: string): Promise<UserDocument> {
  const params = new URLSearchParams({ title });
  const response = await apiFetch(`/documents?${params}`, {
    method: "POST",
    headers: { "Content-Type": "application/pdf", "X-Filename": file.name },
    body: file,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: unknown } | null;
    throw new Error(typeof body?.detail === "string" ? body.detail : `API ${response.status}`);
  }
  return response.json() as Promise<UserDocument>;
}

export async function downloadPdf(document: UserDocument): Promise<void> {
  const response = await apiFetch(`/documents/${encodeURIComponent(document.id)}/file`);
  if (!response.ok) throw new Error(`API ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  const anchor = window.document.createElement("a");
  anchor.href = url;
  anchor.download = document.filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function deletePdf(id: string): Promise<void> {
  const response = await apiFetch(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!response.ok) throw new Error(`API ${response.status}`);
}
