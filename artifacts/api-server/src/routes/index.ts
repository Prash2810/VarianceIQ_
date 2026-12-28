import { Router, type IRouter } from "express";
import healthRouter from "./health.ts";
import {
  createVarianceRouter,
  type VarianceAnalyzer,
} from "./variance/analyze.ts";
import {
  createWorkbookUploadRouter,
  type WorkbookAnalyzer,
} from "./variance/workbook-upload.ts";
import type { WorkbookSubmissionStore } from "../lib/workbook-submission-store.ts";
import {
  createVarianceCommentaryRouter,
  type VarianceCommentaryGenerator,
} from "./variance/commentary.ts";

export function createRouter(
  options: {
    varianceAnalyzer?: VarianceAnalyzer;
    workbookAnalyzer?: WorkbookAnalyzer;
    workbookSubmissionStore?: WorkbookSubmissionStore;
    commentaryGenerator?: VarianceCommentaryGenerator;
  } = {},
): IRouter {
  const router: IRouter = Router();

  router.use(healthRouter);
  router.use(createVarianceRouter(options.varianceAnalyzer));
  router.use(
    createWorkbookUploadRouter(
      options.workbookAnalyzer,
      options.workbookSubmissionStore,
    ),
  );
  router.use(createVarianceCommentaryRouter(options.commentaryGenerator));

  return router;
}
