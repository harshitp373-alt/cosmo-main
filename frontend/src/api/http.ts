import type { DataSource } from "./dataSource";

const BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8020";
const REQUEST_TIMEOUT_MS = 15_000;

/** Fetch from the API with a bounded wait and a useful timeout message. */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${BASE}${path}`, {
      ...init,
      credentials: "include",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new Error(`API request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`);
    }
    throw error;
  }
}

/** GET a JSON answer from the API, or throw a clear error. */
export async function apiGet<T>(path: string): Promise<T> {
  const res = await apiFetch(path);
  if (!res.ok) throw await apiError(res, path);
  return res.json() as Promise<T>;
}

/** POST some JSON to the API and read the JSON answer. */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await apiError(res, path);
  return res.json() as Promise<T>;
}

async function apiError(response: Response, path: string): Promise<Error> {
  const body = await response.json().catch(() => null) as { detail?: unknown } | null;
  const detail = typeof body?.detail === "string" ? body.detail : `API ${response.status} on ${path}`;
  return new Error(detail);
}

/** Keeps the same DataSource contract as the mock adapter, by asking the API. */
export const httpSource: DataSource = {
  getStats: () => apiGet("/stats"),
  getTaxonomy: () => apiGet("/taxonomy"),
  getDomains: () => apiGet("/domains"),
  getCountries: () => apiGet("/countries"),
  getRecentPapers: (limit) => apiGet(`/papers/recent?limit=${limit}`),
  getFacets: () => apiGet("/papers/facets"),
  queryPapers: (query) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== "") params.set(key, String(value));
    });
    return apiGet(`/papers?${params}`);
  },
  getPaper: async (id) => {
    const res = await apiFetch(`/papers/${encodeURIComponent(id)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`API ${res.status}`);
    return res.json();
  },
};
