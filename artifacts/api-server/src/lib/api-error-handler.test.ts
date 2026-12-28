import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { apiErrorHandler } from "./api-error-handler.ts";

test("returns a generic 500 without exposing unexpected internal errors", () => {
  let statusCode: number | undefined;
  let responseBody: unknown;
  const response = {
    headersSent: false,
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      responseBody = body;
      return this;
    },
  } as unknown as Response;

  apiErrorHandler(
    new Error("sensitive internal details must not be returned"),
    {} as Request,
    response,
    () => assert.fail("Unexpected error was forwarded."),
  );

  assert.equal(statusCode, 500);
  assert.deepEqual(responseBody, { error: "Internal server error." });
  assert.ok(!JSON.stringify(responseBody).includes("sensitive"));
});
