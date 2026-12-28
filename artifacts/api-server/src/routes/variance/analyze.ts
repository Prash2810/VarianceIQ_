import { Router, type IRouter } from "express";
import {
  AnalyzeVarianceBody,
  AnalyzeVarianceResponse,
} from "@workspace/api-zod";
import {
  analyzeDepreciationVarianceForComparison,
  VarianceAnalysisInputError,
  type DepreciationProjectComparisonInput,
  type MaterialityThresholds,
  type VarianceComparison,
} from "../../lib/variance-analysis";

export type VarianceAnalyzer = typeof analyzeDepreciationVarianceForComparison;

export function createVarianceRouter(
  analyze: VarianceAnalyzer = analyzeDepreciationVarianceForComparison,
): IRouter {
  const router: IRouter = Router();

  router.post("/variance/analyze", (req, res, next) => {
    if (!req.is("application/json")) {
      res.status(415).json({ error: "Content-Type must be application/json." });
      return;
    }

    const parsed = AnalyzeVarianceBody.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => {
        const path = issue.path.map(String).join(".") || "body";
        return `${path}: ${issue.message}`;
      });
      res.status(400).json({
        error: "Invalid variance analysis request.",
        details,
      });
      return;
    }

    try {
      const comparison = parsed.data.comparison as VarianceComparison;
      const projects =
        parsed.data.projects as DepreciationProjectComparisonInput[];
      const materiality =
        parsed.data.materiality as Partial<MaterialityThresholds> | undefined;
      const result = analyze(projects, comparison, { materiality });

      res.json(
        AnalyzeVarianceResponse.parse({
          fiscalYear: 2026,
          currency: "USD",
          result,
        }),
      );
    } catch (error) {
      if (error instanceof VarianceAnalysisInputError) {
        res.status(400).json({
          error: "Invalid financial input.",
          details: [error.message],
        });
        return;
      }
      next(error);
    }
  });

  return router;
}

export default createVarianceRouter();
