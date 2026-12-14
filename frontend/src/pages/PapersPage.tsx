
import { api } from "../api";
import { AsyncView } from "../components/AsyncView";
import { PaperCard } from "../components/PaperCard";
import { useAsync } from "../hooks/useAsync";

export function PapersPage() {
  const state = useAsync(
    () => api.queryPapers({ page: 1, page_size: 20 }),
    []
  );

  return (
    <div className="container-cosmos py-10">
      <h1 className="text-3xl font-semibold">
        Research Papers
      </h1>

      <p className="mt-2 text-sm text-navy-500">
        Explore research papers in the COSMOS database.
      </p>

      <div className="mt-6">
        <AsyncView state={state} loading="Loading research papers...">
          {(result) => (
            <div className="space-y-4">
              <p className="text-sm text-navy-500">
                {result.total} papers found
              </p>

              {result.items.map((paper) => (
                <PaperCard key={paper.paper_id} paper={paper} />
              ))}
            </div>
          )}
        </AsyncView>
      </div>
    </div>
  );
}
