import { useState, type FormEvent } from "react";
import { askQuestion, comparePapers, type AskResponse, type PaperComparison } from "../api/ask";
import { apiGet } from "../api/http";
import { AnswerCard } from "../components/AnswerCard";
import { NeedsApi } from "../components/NeedsApi";
import { AsyncView } from "../components/AsyncView";
import { CosmicLoader, GlassCard } from "../components/ui";
import { useAsync } from "../hooks/useAsync";

function PaperCompare() {
  const [ids, setIds] = useState("");
  const [result, setResult] = useState<PaperComparison | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(""); setResult(null);
    try { setResult(await comparePapers(ids.split(",").map((id) => id.trim()).filter(Boolean))); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "Comparison failed."); }
    finally { setBusy(false); }
  };
  return <GlassCard className="mt-6 p-5">
    <h2 className="font-semibold">Compare research papers</h2>
    <p className="mt-1 text-sm text-navy-500">Enter 2–4 paper IDs from paper detail pages. Requires a configured hosted AI provider.</p>
    <form onSubmit={(event) => void submit(event)} className="mt-3 flex gap-2">
      <label htmlFor="compare-ids" className="sr-only">Comma-separated paper IDs</label>
      <input id="compare-ids" value={ids} onChange={(event) => setIds(event.target.value)} required placeholder="demo-00100, demo-00101" className="h-10 min-w-0 flex-1 rounded-xl border border-lavender-200 px-3 text-sm" />
      <button disabled={busy} className="rounded-full bg-violet-500 px-4 text-sm text-white disabled:opacity-50">{busy ? "Comparing..." : "Compare"}</button>
    </form>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {result && <div className="mt-4 text-sm"><p>{result.answer}</p><p className="mt-2 text-xs text-navy-500">Sources: {result.sources.map((source) => `[${source.citation}] ${source.title}`).join("; ")}</p></div>}
  </GlassCard>;
}

const EXAMPLES = [
  "What techniques are used to detect spacecraft faults?",
  "How is computer vision used for spacecraft navigation?",
  "How are spacecraft becoming autonomous?",
];

type Turn = { id: number; question: string; result?: AskResponse; error?: string };

function Chat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const busy = turns.some((t) => !t.result && !t.error);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const id = Date.now();
    setTurns((ts) => [...ts, { id, question: q }]);
    setText("");
    try {
      const result = await askQuestion(q);
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, result } : t)));
    } catch (e) {
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, error: (e as Error).message } : t)));
    }
  };

  return (
    <>
      {turns.length === 0 && (
        <GlassCard className="mt-8 p-6">
          <p className="text-sm font-semibold">Try asking</p>
          <div className="mt-3 flex flex-col gap-2">
            {EXAMPLES.map((q) => (
              <button key={q} type="button" onClick={() => void ask(q)} className="rounded-xl bg-white/60 px-4 py-2.5 text-left text-sm hover:bg-white">{q}</button>
            ))}
          </div>
        </GlassCard>
      )}
      <div className="mt-8 space-y-8" aria-live="polite">
        {turns.map((t) => (
          <section key={t.id}>
            <p className="mb-3 ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-violet-500 px-4 py-2.5 text-white">{t.question}</p>
            {!t.result && !t.error && <CosmicLoader label="Retrieving papers and checking the evidence…" />}
            {t.error && <GlassCard className="p-4 text-sm">Couldn't reach the assistant: {t.error}</GlassCard>}
            {t.result && <AnswerCard r={t.result} />}
          </section>
        ))}
      </div>
      <form className="sticky bottom-4 mt-8" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
        <label htmlFor="assistant-q" className="sr-only">Your question</label>
        <div className="glass flex gap-2 rounded-2xl p-2">
          <input id="assistant-q" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000}
            placeholder="Ask a question about space research…" className="h-11 flex-1 bg-transparent px-3 focus:outline-none" />
          <button type="submit" disabled={busy || !text.trim()} className="h-11 rounded-xl bg-violet-500 px-5 font-medium text-white disabled:opacity-40">Ask</button>
        </div>
      </form>
    </>
  );
}

export function AssistantPage() {
  const provider = useAsync(() => apiGet<{ provider: string; ready: boolean; missing_environment_variable: string | null }>("/assistant/status"), []);
  return (
    <div className="container-cosmos max-w-4xl py-10">
      <p className="eyebrow">Research assistant</p>
      <h1 className="mt-1 text-3xl font-semibold">Ask the research corpus</h1>
      <p className="mt-2 text-navy-500">Answers come only from retrieved papers, and every sentence cites its source. If the corpus doesn't hold enough evidence, the assistant says so.</p>
      <AsyncView state={provider} loading="Checking AI provider configuration...">
        {(status) => <p className="mt-3 text-sm text-navy-500">Provider: {status.provider}{status.ready ? status.provider === "extractive" ? " (extractive answers; hosted AI is not configured)" : " (ready)" : ` unavailable. Set ${status.missing_environment_variable ?? "LLM_PROVIDER"} in the backend environment.`}</p>}
      </AsyncView>
      <PaperCompare />
      <NeedsApi feature="The research assistant"><Chat /></NeedsApi>
    </div>
  );
}
