import { Router, type IRouter, type Response } from "express";
import {
  GenerateVarianceCommentaryBody,
  GenerateVarianceCommentaryResponse,
  type VarianceCommentaryInput,
  type VarianceCommentaryResponse,
} from "@workspace/api-zod";
import {
  GEMINI_COMMENTARY_MODEL,
  generateVarianceCommentary,
  VarianceCommentaryError,
  type CommentaryValidationReason,
} from "../../lib/variance-commentary.ts";
import { logger } from "../../lib/logger.ts";

export type VarianceCommentaryGenerator = (
  summary: VarianceCommentaryInput,
) => Promise<VarianceCommentaryResponse>;

type CommentaryErrorCode =
  | "INVALID_COMMENTARY_SUMMARY"
  | "AI_NOT_CONFIGURED"
  | "AI_COMMENTARY_MALFORMED_JSON"
  | "AI_COMMENTARY_SEMANTIC_REJECTION"
  | "AI_COMMENTARY_TIMEOUT"
  | "AI_COMMENTARY_RATE_LIMITED"
  | "AI_COMMENTARY_PROVIDER_REJECTED"
  | "AI_COMMENTARY_PROVIDER_ERROR"
  | "AI_COMMENTARY_INTERNAL_ERROR";

type CommentaryFailureResponse = {
  status: number;
  code: CommentaryErrorCode;
  message: string;
  failureCategory: string;
  upstreamStatus?: number;
  validationReason?: CommentaryValidationReason;
};

function findUnknownKey(
  input: unknown,
  parsed: unknown,
  path = "body",
): string | undefined {
  if (Array.isArray(input) && Array.isArray(parsed)) {
    for (let index = 0; index < input.length; index += 1) {
      const unknown = findUnknownKey(input[index], parsed[index], `${path}[${index}]`);
      if (unknown) return unknown;
    }
    return undefined;
  }
  if (
    typeof input !== "object" ||
    input === null ||
    Array.isArray(input) ||
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    return undefined;
  }

  const allowedKeys = new Set(Object.keys(parsed));
  for (const key of Object.keys(input)) {
    if (!allowedKeys.has(key)) return `${path}.${key}`;
  }
  for (const key of Object.keys(input)) {
    const unknown = findUnknownKey(
      (input as Record<string, unknown>)[key],
      (parsed as Record<string, unknown>)[key],
      `${path}.${key}`,
    );
    if (unknown) return unknown;
  }
  return undefined;
}

function fail(
  status: number,
  res: Response,
  code: CommentaryErrorCode,
  error: string,
  details?: string[],
): void {
  res.status(status).json({ code, error, ...(details?.length ? { details } : {}) });
}

function expectedClassification(
  varianceUsd: number,
): "Unfavourable" | "Favourable" | "No movement" {
  return varianceUsd > 0
    ? "Unfavourable"
    : varianceUsd < 0
      ? "Favourable"
      : "No movement";
}

function validateMeasure(
  measure: VarianceCommentaryInput["total"],
  path: string,
): string[] {
  const issues: string[] = [];
  const expectedVarianceCents =
    Math.round(measure.currentFy2026Usd * 100) -
    Math.round(measure.comparisonFy2026Usd * 100);
  const suppliedVarianceCents = Math.round(measure.varianceUsd * 100);
  if (Math.abs(expectedVarianceCents - suppliedVarianceCents) > 1) {
    issues.push(`${path}.varianceUsd does not match the supplied totals.`);
  }
  if (measure.classification !== expectedClassification(measure.varianceUsd)) {
    issues.push(`${path}.classification does not match the supplied variance sign.`);
  }
  if (
    measure.materiality.flagged !==
    (measure.materiality.absoluteFlag || measure.materiality.relativeFlag === true)
  ) {
    issues.push(`${path}.materiality.flagged does not match the supplied flags.`);
  }
  return issues;
}

function validateGroupTotals(
  groups: Array<{
    currentFy2026Usd: number;
    comparisonFy2026Usd: number;
    varianceUsd: number;
  }>,
  total: VarianceCommentaryInput["total"],
  groupName: string,
): string[] {
  if (groups.length === 0) return [];
  const fields = [
    "currentFy2026Usd",
    "comparisonFy2026Usd",
    "varianceUsd",
  ] as const;
  const issues: string[] = [];
  for (const field of fields) {
    const sumCents = groups.reduce(
      (sum, group) => sum + Math.round(group[field] * 100),
      0,
    );
    const totalCents = Math.round(total[field] * 100);
    if (Math.abs(sumCents - totalCents) > 1) {
      issues.push(`${groupName} ${field} does not reconcile to the supplied total.`);
    }
  }
  return issues;
}

function validateCommentarySummary(
  summary: VarianceCommentaryInput,
): string[] {
  const issues = validateMeasure(summary.total, "total");
  for (const [index, group] of summary.byRegion.entries()) {
    issues.push(...validateMeasure(group, `byRegion[${index}]`));
  }
  for (const [index, group] of summary.byBuilding.entries()) {
    issues.push(...validateMeasure(group, `byBuilding[${index}]`));
  }
  for (const [index, group] of summary.byAnalystCategory.entries()) {
    issues.push(...validateMeasure(group, `byAnalystCategory[${index}]`));
  }

  const regions = summary.byRegion.map((group) => group.region);
  if (new Set(regions).size !== regions.length) {
    issues.push("byRegion must contain each region at most once.");
  }
  const buildings = summary.byBuilding.map(
    (group) => `${group.region}:${group.buildingGroup}`,
  );
  if (new Set(buildings).size !== buildings.length) {
    issues.push("byBuilding must contain each anonymous building group at most once.");
  }
  const categories = summary.byAnalystCategory.map(
    (group) => group.analystCategory,
  );
  if (new Set(categories).size !== categories.length) {
    issues.push("byAnalystCategory must contain each category at most once.");
  }

  issues.push(
    ...validateGroupTotals(summary.byRegion, summary.total, "byRegion"),
    ...validateGroupTotals(summary.byBuilding, summary.total, "byBuilding"),
    ...validateGroupTotals(
      summary.byAnalystCategory,
      summary.total,
      "byAnalystCategory",
    ),
  );
  return issues;
}

function errorStatusAndMessage(
  error: unknown,
): CommentaryFailureResponse {
  if (!(error instanceof VarianceCommentaryError)) {
    return {
      status: 500,
      code: "AI_COMMENTARY_INTERNAL_ERROR",
      message: "AI commentary could not be generated. Deterministic results are unchanged.",
      failureCategory: "internal_unexpected",
    };
  }
  const kind = error.kind;
  const upstreamStatus = error.upstreamStatus;
  switch (kind) {
    case "not_configured":
      return {
        status: 503,
        code: "AI_NOT_CONFIGURED",
        message:
          "AI commentary is not configured. Add GEMINI_API_KEY through Replit Secrets; deterministic workbook analysis remains available.",
        failureCategory: kind,
      };
    case "invalid_response":
      return {
        status: 502,
        code: "AI_COMMENTARY_SEMANTIC_REJECTION",
        message:
          "Gemini's response did not pass the evidence and content checks. Deterministic results are unchanged.",
        failureCategory: "semantic_validation_rejection",
        ...(error.validationReason
          ? { validationReason: error.validationReason }
          : {}),
      };
    case "malformed_json":
      return {
        status: 502,
        code: "AI_COMMENTARY_MALFORMED_JSON",
        message:
          "Gemini returned an unreadable response. Deterministic results are unchanged.",
        failureCategory: kind,
      };
    case "timeout":
      return {
        status: 504,
        code: "AI_COMMENTARY_TIMEOUT",
        message: "AI commentary timed out. Deterministic results are unchanged.",
        failureCategory: kind,
      };
    case "provider_rate_limited":
      return {
        status: 503,
        code: "AI_COMMENTARY_RATE_LIMITED",
        message:
          "The AI provider is temporarily rate-limited. Try again later; deterministic results are unchanged.",
        failureCategory: kind,
        upstreamStatus,
      };
    case "provider_http_4xx":
      return {
        status: 502,
        code: "AI_COMMENTARY_PROVIDER_REJECTED",
        message:
          "The AI provider rejected the request. Check provider model access and configuration; deterministic results are unchanged.",
        failureCategory: kind,
        upstreamStatus,
      };
    case "provider_http_5xx":
    case "provider_transport_error":
      return {
        status: 502,
        code: "AI_COMMENTARY_PROVIDER_ERROR",
        message:
          "The AI provider is temporarily unavailable. Deterministic results are unchanged.",
        failureCategory: kind,
        upstreamStatus,
      };
  }
}

export function createVarianceCommentaryRouter(
  generate: VarianceCommentaryGenerator = generateVarianceCommentary,
): IRouter {
  const router: IRouter = Router();

  router.post("/variance/commentary", async (req, res) => {
    if (!req.is("application/json")) {
      fail(
        415,
        res,
        "INVALID_COMMENTARY_SUMMARY",
        "Content-Type must be application/json.",
      );
      return;
    }

    const parsed = GenerateVarianceCommentaryBody.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.slice(0, 20).map((issue) => {
        const path = issue.path.map(String).join(".") || "body";
        return `${path}: ${issue.message}`;
      });
      fail(
        400,
        res,
        "INVALID_COMMENTARY_SUMMARY",
        "Provide only a bounded deterministic FY2026 workbook summary.",
        details,
      );
      return;
    }

    const unknownKey = findUnknownKey(req.body, parsed.data);
    if (unknownKey) {
      fail(
        400,
        res,
        "INVALID_COMMENTARY_SUMMARY",
        "Arbitrary instructions and unsupported summary fields are not accepted.",
        [`Unsupported field: ${unknownKey}`],
      );
      return;
    }

    const summary = parsed.data as VarianceCommentaryInput;
    const consistencyIssues = validateCommentarySummary(summary);
    if (consistencyIssues.length > 0) {
      fail(
        400,
        res,
        "INVALID_COMMENTARY_SUMMARY",
        "The supplied deterministic totals and groupings do not reconcile.",
        consistencyIssues.slice(0, 20),
      );
      return;
    }

    const startedAt = Date.now();
    try {
      const response = GenerateVarianceCommentaryResponse.parse(
        await generate(summary),
      );
      res.json(response);
    } catch (error) {
      const mapped = errorStatusAndMessage(error);
      logger.warn(
        {
          event: "variance_commentary_failure",
          failureCategory: mapped.failureCategory,
          ...(mapped.upstreamStatus === undefined
            ? {}
            : { upstreamStatus: mapped.upstreamStatus }),
          ...(mapped.validationReason
            ? { validationReason: mapped.validationReason }
            : {}),
          elapsedMs: Date.now() - startedAt,
          model: GEMINI_COMMENTARY_MODEL,
        },
        "Variance commentary request failed",
      );
      fail(mapped.status, res, mapped.code, mapped.message);
    }
  });

  return router;
}

export default createVarianceCommentaryRouter();
