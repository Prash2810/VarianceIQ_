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

export function createRouter(
  options: {
    varianceAnalyzer?: VarianceAnalyzer;
    workbookAnalyzer?: WorkbookAnalyzer;
  } = {},
): IRouter {
  const router: IRouter = Router();

  router.use(healthRouter);
  router.use(createVarianceRouter(options.varianceAnalyzer));
  router.use(createWorkbookUploadRouter(options.workbookAnalyzer));

  return router;
}
