import app from "./app";
import { logger } from "./lib/logger";

export { createApiApp } from "./app";
export {
  GEMINI_COMMENTARY_MODEL,
  GEMINI_COMMENTARY_HTTP_RETRY_ATTEMPTS,
  GEMINI_COMMENTARY_TIMEOUT_MS,
  VarianceCommentaryError,
  generateVarianceCommentary,
  resolveGeminiCommentaryTimeoutMs,
} from "./lib/variance-commentary";
export { createVarianceCommentaryRouter } from "./routes/variance/commentary";

if (process.env.NODE_ENV !== "test") {
  const rawPort = process.env["PORT"];

  if (!rawPort) {
    throw new Error(
      "PORT environment variable is required but was not provided.",
    );
  }

  const port = Number(rawPort);

  if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value: "${rawPort}"`);
  }

  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
  });
}
