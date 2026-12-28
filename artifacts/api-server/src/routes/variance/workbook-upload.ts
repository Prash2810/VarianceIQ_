import multer from "multer";
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  Router,
  type IRouter,
  type RequestHandler,
  type Response,
} from "express";
import {
  AnalyzeVarianceWorkbookBody,
  AnalyzeVarianceWorkbookResponse,
  type VarianceWorkbookAnalysisPayload,
} from "@workspace/api-zod";
import {
  VARIANCE_COMPARISONS,
  analyzeDepreciationVarianceForComparison,
  VarianceAnalysisInputError,
  type DepreciationProjectComparisonInput,
  type VarianceComparison,
} from "../../lib/variance-analysis.ts";
import {
  parseVarianceWorkbook,
  WorkbookValidationError,
  type WorkbookIssue,
} from "../../lib/workbook-parser.ts";
import { logger } from "../../lib/logger.ts";
import {
  databaseWorkbookSubmissionStore,
  type WorkbookSubmissionStore,
} from "../../lib/workbook-submission-store.ts";

const MAX_WORKBOOK_BYTES = 10 * 1024 * 1024;
const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type WorkbookAnalyzer =
  typeof analyzeDepreciationVarianceForComparison;

function requestIssue(
  code: string,
  message: string,
  column: string | null = null,
): WorkbookIssue {
  return {
    sheet: "Request",
    row: null,
    column,
    code,
    message,
  };
}

function respondWithIssue(
  res: Response,
  status: number,
  error: string,
  issue: WorkbookIssue,
): void {
  res.status(status).json({ error, issues: [issue] });
}

function safeWorkbookFilename(originalName: string): string {
  const baseName = path.posix.basename(originalName.replace(/\\/g, "/"));
  return (
    baseName.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 255) ||
    "uploaded-workbook.xlsx"
  );
}

function sanitizeForPersistence(
  payload: VarianceWorkbookAnalysisPayload,
): VarianceWorkbookAnalysisPayload {
  const buildingNames = new Map(
    payload.analysis.byBuilding.map((item, index) => [
      `${item.region}\u0000${item.building}`,
      `Building group ${String(index + 1).padStart(2, "0")}`,
    ]),
  );
  const safeBuildingLabel = (region: string, building: string) =>
    buildingNames.get(`${region}\u0000${building}`) ?? "Building group";
  const farChecks = payload.reconciliation.farChecks.map((check, index) => {
    const sequence = String(index + 1).padStart(2, "0");
    return {
      ...check,
      projectId: `FAR check ${sequence}`,
      assetId: `FAR asset ${sequence}`,
      detail:
        check.computedStatus === "PASS"
          ? "FAR reconciliation passed."
          : "FAR reconciliation requires review.",
    };
  });
  const qaChecks = payload.reconciliation.qaChecks.map((check, index) => ({
    ...check,
    check: `QA check ${String(index + 1).padStart(2, "0")}`,
  }));
  const scenarioChecks = payload.reconciliation.scenarioChecks.map(
    (check, index) => ({
      ...check,
      check: `Scenario check ${String(index + 1).padStart(2, "0")}`,
    }),
  );
  const safeWarnings = [
    ...(qaChecks.some(
      (check) => check.computedStatus !== "PASS",
    )
      ? ["One or more workbook QA notes differ from recalculated controls."]
      : []),
    ...(scenarioChecks.some(
      (check) => check.computedStatus !== "PASS",
    )
      ? ["One or more workbook scenario checks require review."]
      : []),
    ...(farChecks.some((check) => check.computedStatus !== "PASS")
      ? ["One or more FAR reconciliations require review."]
      : []),
    ...(payload.reconciliation.dollarControlStatus === "FAIL"
      ? ["Schedule-to-Control_Summary dollar totals do not reconcile."]
      : []),
    ...(payload.reconciliation.percentageStatus === "UNVERIFIED"
      ? [payload.reconciliation.percentageDetail]
      : []),
  ];

  const sanitizeComparisonAnalysis = (
    analysis: VarianceWorkbookAnalysisPayload["analysis"],
  ): VarianceWorkbookAnalysisPayload["analysis"] => ({
      ...analysis,
      byBuilding: analysis.byBuilding.map((item) => ({
        ...item,
        building: safeBuildingLabel(item.region, item.building),
      })),
      byProject: [],
    });

  return {
    ...payload,
    analysis: sanitizeComparisonAnalysis(payload.analysis),
    comparisonAnalyses: {
      priorMonthForecast: sanitizeComparisonAnalysis(
        payload.comparisonAnalyses.priorMonthForecast,
      ),
      approvedBudget: sanitizeComparisonAnalysis(
        payload.comparisonAnalyses.approvedBudget,
      ),
    },
    validation: {
      ...payload.validation,
      warnings: safeWarnings,
    },
    reconciliation: {
      ...payload.reconciliation,
      byBuilding: payload.reconciliation.byBuilding.map((item) => ({
        ...item,
        building: safeBuildingLabel(item.region, item.building),
      })),
      qaChecks,
      scenarioChecks,
      farChecks,
    },
    recordLineage: [],
  };
}

function persistenceUnavailable(res: Response): void {
  res.status(503).json({
    code: "WORKBOOK_PERSISTENCE_UNAVAILABLE",
    error:
      "The workbook could not be saved or loaded. Please retry; existing saved results are unchanged.",
  });
}

export function createWorkbookUploadRouter(
  analyze: WorkbookAnalyzer = analyzeDepreciationVarianceForComparison,
  store: WorkbookSubmissionStore = databaseWorkbookSubmissionStore,
): IRouter {
  const router: IRouter = Router();
  const receiveFile = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_WORKBOOK_BYTES,
      files: 1,
      fields: 1,
      parts: 2,
      fieldSize: 128,
    },
  }).single("file");

  const parseMultipart: RequestHandler = (req, res, next) => {
    if (!req.is("multipart/form-data")) {
      respondWithIssue(
        res,
        415,
        "Unsupported workbook upload content type.",
        requestIssue(
          "UNSUPPORTED_CONTENT_TYPE",
          "Send multipart/form-data with one .xlsx file and a comparison field.",
        ),
      );
      return;
    }

    receiveFile(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          respondWithIssue(
            res,
            413,
            "Workbook file exceeds the 10 MB limit.",
            requestIssue(
              "FILE_TOO_LARGE",
              "Choose an .xlsx workbook no larger than 10 MB.",
              "file",
            ),
          );
          return;
        }
        respondWithIssue(
          res,
          400,
          "Invalid multipart workbook request.",
          requestIssue(
            "INVALID_MULTIPART_REQUEST",
            "Send exactly one file field named file and one comparison field.",
          ),
        );
        return;
      }
      if (error) {
        respondWithIssue(
          res,
          400,
          "Malformed multipart workbook request.",
          requestIssue(
            "MALFORMED_MULTIPART",
            "The multipart request could not be read.",
          ),
        );
        return;
      }
      next();
    });
  };

  router.get("/variance/workbook/latest", async (_req, res) => {
    try {
      const latest = await store.latest();
      if (!latest) {
        res.json({ submission: null });
        return;
      }
      const savedPayload = latest.analysisResult as unknown as {
        analysis?: { byRegionAndAnalystCategory?: unknown };
        comparisonAnalyses?: unknown;
        monthlyTrend?: unknown;
      };
      if (
        !savedPayload.analysis?.byRegionAndAnalystCategory ||
        !savedPayload.comparisonAnalyses ||
        !savedPayload.monthlyTrend
      ) {
        res.status(409).json({
          code: "WORKBOOK_REANALYSIS_REQUIRED",
          error:
            "This saved result predates comparison switching and monthly trends. The original workbook is not stored; upload it again to regenerate the missing aggregates.",
        });
        return;
      }
      if (latest.comparison !== latest.analysisResult.comparison) {
        throw new Error("Saved workbook comparison does not match its result.");
      }
      const submission = AnalyzeVarianceWorkbookResponse.parse({
        ...latest.analysisResult,
        persisted: true,
        submissionId: latest.submissionId,
        filename: latest.filename,
        createdAt: latest.createdAt.toISOString(),
        updatedAt: latest.updatedAt.toISOString(),
        reviewStatus: latest.reviewStatus,
      });
      res.json({ submission });
    } catch {
      logger.error(
        { event: "workbook_submission_load_failed" },
        "Saved workbook result could not be loaded.",
      );
      persistenceUnavailable(res);
    }
  });

  router.post("/variance/workbook/analyze", parseMultipart, async (req, res, next) => {
    if (!req.file) {
      respondWithIssue(
        res,
        400,
        "Workbook file is required.",
        requestIssue("MISSING_FILE", "Choose one .xlsx workbook.", "file"),
      );
      return;
    }

    const extension = path.extname(req.file.originalname).toLowerCase();
    if (extension !== ".xlsx" || req.file.mimetype !== XLSX_MIME) {
      respondWithIssue(
        res,
        415,
        "Unsupported workbook file type.",
        requestIssue(
          "UNSUPPORTED_FILE_TYPE",
          "Only a non-macro .xlsx file with the standard Excel workbook MIME type is supported.",
          "file",
        ),
      );
      return;
    }

    const bodyKeys = Object.keys(req.body ?? {});
    if (bodyKeys.some((key) => key !== "comparison")) {
      respondWithIssue(
        res,
        400,
        "Invalid workbook request fields.",
        requestIssue(
          "UNSUPPORTED_REQUEST_FIELD",
          'The only supported text field is "comparison".',
        ),
      );
      return;
    }
    const comparisonBody = AnalyzeVarianceWorkbookBody.pick({
      comparison: true,
    }).safeParse({ comparison: req.body?.comparison });
    if (!comparisonBody.success) {
      respondWithIssue(
        res,
        400,
        "Invalid workbook comparison.",
        requestIssue(
          "INVALID_COMPARISON",
          "Choose exactly Current Forecast vs Prior Month Forecast or Current Forecast vs Approved Budget.",
          "comparison",
        ),
      );
      return;
    }

    let payload: VarianceWorkbookAnalysisPayload;
    try {
      const comparison =
        comparisonBody.data.comparison as VarianceComparison;
      const parsedWorkbook = await parseVarianceWorkbook(
        Buffer.from(req.file.buffer),
        comparison,
      );
      const priorComparison = VARIANCE_COMPARISONS[0];
      const budgetComparison = VARIANCE_COMPARISONS[1];
      const comparisonAnalyses = {
        priorMonthForecast: analyze(
          parsedWorkbook.projectsByComparison[priorComparison] as DepreciationProjectComparisonInput[],
          priorComparison,
        ),
        approvedBudget: analyze(
          parsedWorkbook.projectsByComparison[budgetComparison] as DepreciationProjectComparisonInput[],
          budgetComparison,
        ),
      };
      const result =
        comparison === priorComparison
          ? comparisonAnalyses.priorMonthForecast
          : comparisonAnalyses.approvedBudget;
      payload = {
        fiscalYear: 2026,
        currency: "USD",
        dataSource: "uploaded-workbook",
        comparison,
        analysis: result,
        comparisonAnalyses,
        monthlyTrend: parsedWorkbook.monthlyTrend,
        validation: parsedWorkbook.validation,
        reconciliation: parsedWorkbook.reconciliation,
        recordLineage: parsedWorkbook.recordLineage,
      };
    } catch (error) {
      if (error instanceof WorkbookValidationError) {
        res.status(400).json({
          error: "Workbook validation failed.",
          issues: error.issues,
        });
        return;
      }
      if (error instanceof VarianceAnalysisInputError) {
        res.status(400).json({
          error: "Workbook financial values could not be analyzed.",
          issues: [
            requestIssue(
              "CALCULATION_INPUT_INVALID",
              "Review the monthly inputs, region, building, and analyst category values.",
            ),
          ],
        });
        return;
      }
      next(error);
      return;
    }

    const now = new Date();
    const submissionId = randomUUID();
    const filename = safeWorkbookFilename(req.file.originalname);
    let response;
    try {
      response = AnalyzeVarianceWorkbookResponse.parse({
        ...payload,
        persisted: true,
        submissionId,
        filename,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        reviewStatus: "pending_unreviewed",
      });
    } catch (error) {
      next(error);
      return;
    }

    try {
      await store.save({
        submissionId,
        createdAt: now,
        updatedAt: now,
        comparison: payload.comparison,
        filename,
        analysisResult: sanitizeForPersistence(payload),
      });
    } catch {
      logger.error(
        { event: "workbook_submission_save_failed" },
        "Workbook analysis could not be saved.",
      );
      persistenceUnavailable(res);
      return;
    }

    res.json(response);
  });

  return router;
}

export default createWorkbookUploadRouter();
