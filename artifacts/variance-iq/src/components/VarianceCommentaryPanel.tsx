import { useEffect, useState } from "react";
import {
  useGenerateVarianceCommentary,
  type VarianceCommentaryError,
  type VarianceCommentaryResponse,
  type VarianceWorkbookAnalysisResponse,
} from "@workspace/api-client-react";
import { AlertCircle, FileSearch, LoaderCircle, Sparkles } from "lucide-react";
import { toVarianceCommentaryInput } from "@/data/workbookCommentary";

function readCommentaryFailure(error: unknown): {
  code?: string;
  message: string;
} {
  if (typeof error === "object" && error !== null && "data" in error) {
    const data = (error as { data?: VarianceCommentaryError }).data;
    if (data && typeof data.error === "string") {
      return { code: data.code, message: data.error };
    }
  }
  return {
    message:
      "AI commentary is unavailable right now. Deterministic workbook results are unchanged.",
  };
}

function formatUsd(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function VarianceCommentaryPanel({
  analysis,
}: {
  analysis: VarianceWorkbookAnalysisResponse;
}) {
  const mutation = useGenerateVarianceCommentary({
    mutation: { retry: false },
  });
  const [commentary, setCommentary] =
    useState<VarianceCommentaryResponse | null>(null);
  const [failure, setFailure] = useState<{
    code?: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    setCommentary(null);
    setFailure(null);
    mutation.reset();
  }, [analysis, mutation.reset]);

  const generate = () => {
    setFailure(null);
    setCommentary(null);
    try {
      mutation.mutate(
        { data: toVarianceCommentaryInput(analysis) },
        {
          onSuccess: setCommentary,
          onError: (error) => setFailure(readCommentaryFailure(error)),
        },
      );
    } catch {
      setFailure({
        message:
          "This commentary panel requires a successful temporary workbook analysis.",
      });
    }
  };

  return (
    <section
      className="variance-commentary-panel"
      aria-label="AI-generated draft commentary"
      data-testid="variance-commentary-panel"
    >
      <div className="commentary-heading">
        <div className="commentary-heading-mark">
          <Sparkles size={16} />
        </div>
        <div>
          <div className="eyebrow">AI-GENERATED DRAFT — ANALYST REVIEW REQUIRED</div>
          <h3>Variance commentary</h3>
          <p>
            Optional narrative based only on aggregated, deterministic results.
          </p>
        </div>
        <button
          className="commentary-generate-button"
          type="button"
          onClick={generate}
          disabled={mutation.isPending}
          data-testid="button-generate-commentary"
        >
          {mutation.isPending ? (
            <LoaderCircle size={14} className="commentary-spinner" />
          ) : (
            <Sparkles size={14} />
          )}
          {mutation.isPending
            ? "Generating…"
            : failure
              ? "Retry commentary"
              : commentary
                ? "Regenerate commentary"
                : "Generate commentary"}
        </button>
      </div>

      <div className="commentary-data-note">
        <FileSearch size={14} />
        <span>
          Only FY2026 totals, selected comparison, region totals, anonymous
          building groups, analyst categories and control statuses are sent.
          Workbook rows, project IDs and names are excluded.
        </span>
      </div>

      {mutation.isPending && (
        <div className="commentary-state" role="status">
          Generating a short draft. The deterministic analysis remains unchanged.
        </div>
      )}

      {failure && (
        <div
          className={`commentary-error ${failure.code === "AI_NOT_CONFIGURED" ? "commentary-not-configured" : ""}`}
          role="status"
          data-testid="commentary-error"
        >
          <AlertCircle size={15} />
          <div>
            <strong>
              {failure.code === "AI_NOT_CONFIGURED"
                ? "AI commentary not configured"
                : "Commentary unavailable"}
            </strong>
            <span>{failure.message}</span>
            <small>Deterministic workbook analysis and reconciliation are unchanged.</small>
          </div>
        </div>
      )}

      {commentary && (
        <div className="commentary-output" data-testid="commentary-output">
          <div className="commentary-draft-banner">
            AI-generated draft · analyst review required · not persisted
          </div>
          <p className="commentary-executive-summary">
            {commentary.executiveSummary}
          </p>
          <small className="commentary-evidence-refs">
            Evidence: {commentary.executiveSummaryEvidenceRefs.join(" · ")}
          </small>

          {commentary.keyMovements.length > 0 && (
            <div className="commentary-movements">
              <h4>Key movements · {analysis.comparison}</h4>
              {commentary.keyMovements.map((movement, index) => (
                <article
                  className="commentary-movement"
                  key={`${movement.groupType}-${movement.groupLabel}-${index}`}
                >
                  <div>
                    <strong>{movement.groupLabel}</strong>
                    <span>
                      {movement.classification} ·{" "}
                      {movement.materialityFlagged
                        ? "materiality flagged"
                        : "not materiality flagged"}
                    </span>
                  </div>
                  <b className="mono">{formatUsd(movement.varianceUsd)}</b>
                  <p>{movement.commentary}</p>
                  <small className="commentary-evidence-refs">
                    Evidence: {movement.evidenceRefs.join(" · ")}
                  </small>
                </article>
              ))}
            </div>
          )}

          {commentary.observations.length > 0 && (
            <div className="commentary-observations">
              <h4>Observations</h4>
              {commentary.observations.map((observation, index) => (
                <article className="commentary-observation" key={index}>
                  <span>
                    {observation.kind === "observed_fact"
                      ? "Observed fact"
                      : "Possible explanation"}
                  </span>
                  <p>{observation.narrative}</p>
                  <small>Evidence: {observation.evidenceRefs.join(" · ")}</small>
                </article>
              ))}
            </div>
          )}

          {commentary.evidenceGaps.length > 0 && (
            <div className="commentary-gaps">
              <h4>Evidence gaps</h4>
              <ul>
                {commentary.evidenceGaps.map((gap) => (
                  <li key={gap}>{gap}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="commentary-footer">
            {commentary.model.provider} · {commentary.model.model} ·{" "}
            {commentary.model.modelVersion}
          </div>
        </div>
      )}
    </section>
  );
}
