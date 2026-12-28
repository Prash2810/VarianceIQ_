import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { createRouter } from "./routes/index.ts";
import type { VarianceAnalyzer } from "./routes/variance/analyze";
import type {
  WorkbookAnalyzer,
} from "./routes/variance/workbook-upload";
import type { WorkbookSubmissionStore } from "./lib/workbook-submission-store.ts";
import type { VarianceCommentaryGenerator } from "./routes/variance/commentary";
import { apiErrorHandler } from "./lib/api-error-handler.ts";
import { logger } from "./lib/logger.ts";

export function createApiApp(
  options: {
    varianceAnalyzer?: VarianceAnalyzer;
    workbookAnalyzer?: WorkbookAnalyzer;
    workbookSubmissionStore?: WorkbookSubmissionStore;
    commentaryGenerator?: VarianceCommentaryGenerator;
  } = {},
): Express {
  const app: Express = express();

  app.use(
    pinoHttp({
      logger,
      serializers: {
        req(req) {
          return {
            id: req.id,
            method: req.method,
            url: req.url?.split("?")[0],
          };
        },
        res(res) {
          return {
            statusCode: res.statusCode,
          };
        },
      },
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: "64kb", strict: true }));
  app.use(express.urlencoded({ extended: true, limit: "64kb" }));

  app.use("/api", createRouter(options));
  app.use(apiErrorHandler);

  return app;
}

const app = createApiApp();

export default app;
