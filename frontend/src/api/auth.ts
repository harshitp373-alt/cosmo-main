import { apiFetch, apiGet } from "./http";

export interface AuthUser { id: string; email: string }
interface AuthResponse { user: AuthUser }

async function sendCredentials(path: string, email: string, password: string): Promise<AuthUser> {
  const response = await apiFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: unknown } | null;
    throw new Error(typeof body?.detail === "string" ? body.detail : `API ${response.status}`);
  }
  return (await response.json() as AuthResponse).user;
}

export const registerAccount = (email: string, password: string) =>
  sendCredentials("/auth/register", email, password);

export const loginAccount = (email: string, password: string) =>
  sendCredentials("/auth/login", email, password);

export async function getCurrentUser(): Promise<AuthUser> {
  return (await apiGet<AuthResponse>("/auth/me")).user;
}

export async function logoutAccount(): Promise<void> {
  const response = await apiFetch("/auth/logout", { method: "POST" });
  if (!response.ok) throw new Error(`API ${response.status}`);
}
