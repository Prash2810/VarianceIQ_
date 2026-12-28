import type { ErrorRequestHandler } from "express";

function getErrorType(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("type" in error)) {
    return undefined;
  }
  return typeof error.type === "string" ? error.type : undefined;
}

export const apiErrorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  next,
) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const type = getErrorType(error);
  if (type === "entity.too.large") {
    res.status(413).json({ error: "Request body exceeds the 64 KB limit." });
    return;
  }
  if (type === "entity.parse.failed") {
    res.status(400).json({ error: "Malformed JSON request body." });
    return;
  }

  // Do not include or log internal error details, request data, or environment values.
  res.status(500).json({ error: "Internal server error." });
};
