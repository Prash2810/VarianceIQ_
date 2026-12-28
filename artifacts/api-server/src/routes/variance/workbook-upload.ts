import multer from "multer";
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
} from "@workspace/api-zod";
import {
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

export function createWorkbookUploadRouter(
  analyze: WorkbookAnalyzer = analyzeDepreciationVarianceForComparison,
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

    try {
      const comparison =
        comparisonBody.data.comparison as VarianceComparison;
      const parsedWorkbook = await parseVarianceWorkbook(
        Buffer.from(req.file.buffer),
        comparison,
      );
      const projects =
        parsedWorkbook.projects as DepreciationProjectComparisonInput[];
      const result = analyze(projects, comparison);
      const response = AnalyzeVarianceWorkbookResponse.parse({
        fiscalYear: 2026,
        currency: "USD",
        dataSource: "uploaded-workbook",
        persisted: false,
        comparison,
        analysis: result,
        validation: parsedWorkbook.validation,
        reconciliation: parsedWorkbook.reconciliation,
        recordLineage: parsedWorkbook.recordLineage,
      });
      res.json(response);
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
    }
  });

  return router;
}

export default createWorkbookUploadRouter();
