import { Router, type IRouter } from "express";
import healthRouter from "./health";
import {
  createVarianceRouter,
  type VarianceAnalyzer,
} from "./variance/analyze";
import {
  createWorkbookUploadRouter,
  type WorkbookAnalyzer,
} from "./variance/workbook-upload";
import {
  createVarianceCommentaryRouter,
  type VarianceCommentaryGenerator,
} from "./variance/commentary";

export function createRouter(
  options: {
    varianceAnalyzer?: VarianceAnalyzer;
    workbookAnalyzer?: WorkbookAnalyzer;
    commentaryGenerator?: VarianceCommentaryGenerator;
  } = {},
): IRouter {
  const router: IRouter = Router();

  router.use(healthRouter);
  router.use(createVarianceRouter(options.varianceAnalyzer));
  router.use(createWorkbookUploadRouter(options.workbookAnalyzer));
  router.use(createVarianceCommentaryRouter(options.commentaryGenerator));

  return router;
}
