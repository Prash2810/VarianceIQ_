import { Router, type IRouter } from "express";
import healthRouter from "./health";
import {
  createVarianceRouter,
  type VarianceAnalyzer,
} from "./variance/analyze";

export function createRouter(varianceAnalyzer?: VarianceAnalyzer): IRouter {
  const router: IRouter = Router();

  router.use(healthRouter);
  router.use(createVarianceRouter(varianceAnalyzer));

  return router;
}
