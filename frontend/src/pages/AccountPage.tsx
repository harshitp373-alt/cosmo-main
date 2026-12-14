import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { GlassCard } from "../components/ui";
import { useAuth } from "../hooks/useAuth";

export function AccountPage() {
  const { user, loading, login, register, logout } = useAuth();
  const [creating, setCreating] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (creating) await register(email, password);
      else await login(email, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from?.startsWith("/") ? from : "/documents", { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Account request failed.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setError(null);
    try { await logout(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Sign out failed."); }
  };

  return (
    <div className="container-cosmos max-w-xl py-12">
      <p className="eyebrow">COSMOS account</p>
      <h1 className="mt-1 text-3xl font-semibold">Your research library</h1>
      {loading ? <p role="status" className="mt-6 text-sm text-navy-500">Checking your session...</p> : user ? (
        <GlassCard className="mt-6 p-6">
          <p>Signed in as <strong>{user.email}</strong></p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link to="/documents" className="rounded-full bg-violet-500 px-4 py-2 text-sm font-medium text-white">Open my documents</Link>
            <button type="button" onClick={() => void signOut()} className="rounded-full border border-lavender-200 px-4 py-2 text-sm">Sign out</button>
          </div>
          {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
        </GlassCard>
      ) : (
        <GlassCard className="mt-6 p-6">
          <div className="mb-5 flex gap-2" role="group" aria-label="Account action">
            <button type="button" aria-pressed={!creating} onClick={() => { setCreating(false); setError(null); }} className={`rounded-full px-4 py-2 text-sm ${!creating ? "bg-lavender-100 font-semibold text-violet-700" : "text-navy-500"}`}>Sign in</button>
            <button type="button" aria-pressed={creating} onClick={() => { setCreating(true); setError(null); }} className={`rounded-full px-4 py-2 text-sm ${creating ? "bg-lavender-100 font-semibold text-violet-700" : "text-navy-500"}`}>Create account</button>
          </div>
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <label className="block text-sm font-medium" htmlFor="account-email">Email
              <input id="account-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-lavender-200 bg-white/70 px-3" />
            </label>
            <label className="block text-sm font-medium" htmlFor="account-password">Password
              <input id="account-password" type="password" autoComplete={creating ? "new-password" : "current-password"} required minLength={creating ? 12 : 1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} className="mt-1 h-11 w-full rounded-xl border border-lavender-200 bg-white/70 px-3" />
            </label>
            {creating && <p className="text-xs text-navy-500">Use at least 12 characters. Your password is stored as a salted hash.</p>}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy} className="rounded-full bg-violet-500 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50">
              {busy ? "Please wait..." : creating ? "Create account" : "Sign in"}
            </button>
          </form>
        </GlassCard>
      )}
    </div>
  );
}
