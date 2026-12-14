
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { AsyncView } from "../components/AsyncView";
import { NeedsApi } from "../components/NeedsApi";
import { Chip, EmptyState, GlassCard } from "../components/ui";
import { useAsync } from "../hooks/useAsync";

export function PaperPage() {
  const { id = "" } = useParams();
  const state = useAsync(() => api.getPaper(id), [id]);

  return (
    <div className="container-cosmos py-10">
      <Link
        to="/papers"
        className="text-sm text-violet-600 hover:underline"
      >
        ← Back to papers
      </Link>

      <NeedsApi feature="Paper details">
        <AsyncView state={state} loading="Loading paper...">
          {(paper) => {
            if (!paper) {
              return <EmptyState title="Paper not found." />;
            }

            return (
              <div className="mt-6 space-y-6">
                <GlassCard className="p-6">
                  <p className="eyebrow">Research paper</p>

                  <h1 className="mt-3 text-2xl font-semibold">
                    {paper.title}
                  </h1>

                  <p className="mt-3 text-sm text-navy-500">
                    {paper.authors.join(", ")}
                  </p>

                  <p className="mt-2 text-sm text-navy-500">
                    {paper.publication_year} ·
                    {paper.journal || paper.conference || "Research"}
                    {paper.country && ` · ${paper.country}`}
                  </p>
                </GlassCard>

                <GlassCard className="p-6">
                  <h2 className="text-lg font-semibold">Abstract</h2>
                  <p className="mt-3 text-sm leading-7">
                    {paper.abstract || "No abstract available."}
                  </p>
                </GlassCard>

                <GlassCard className="p-6">
                  <h2 className="text-lg font-semibold">
                    Research understanding
                  </h2>

                  {[
                    ["Topics", paper.derived.topics],
                    ["Methods", paper.derived.methods],
                    ["Technologies", paper.derived.technologies],
                    ["Missions", paper.derived.missions],
                  ].map(([label, values]) => (
                    <div key={label as string} className="mt-4">
                      <p className="mb-2 text-sm font-semibold">
                        {label}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {(values as string[]).map((value) => (
                          <Chip key={value}>{value}</Chip>
                        ))}
                      </div>
                    </div>
                  ))}
                </GlassCard>

                <p className="text-xs text-navy-500">
                  {paper.is_synthetic
                    ? "Demo data: synthetic research record."
                    : "Research metadata."}
                </p>
              </div>
            );
          }}
        </AsyncView>
      </NeedsApi>
    </div>
  );
}
