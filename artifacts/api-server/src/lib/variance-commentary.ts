import { GoogleGenAI } from "@google/genai";
import {
  GenerateVarianceCommentaryResponse,
  type AnalystCategory,
  type VarianceCommentaryInput,
  type VarianceCommentaryResponse,
} from "@workspace/api-zod";
import { getGeminiApiKey } from "./gemini-config.ts";

export const GEMINI_COMMENTARY_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_COMMENTARY_TIMEOUT_MS = 45_000;
const MIN_COMMENTARY_TIMEOUT_MS = 5_000;
const MAX_COMMENTARY_TIMEOUT_MS = 45_000;
export const GEMINI_COMMENTARY_HTTP_RETRY_ATTEMPTS = 1;
const MAX_OUTPUT_TOKENS = 512;

type CommentaryFailureKind =
  | "not_configured"
  | "timeout"
  | "malformed_json"
  | "invalid_response"
  | "provider_rate_limited"
  | "provider_http_4xx"
  | "provider_http_5xx"
  | "provider_transport_error";

export type CommentaryValidationReason =
  | "missing_field"
  | "extra_field"
  | "invalid_structure"
  | "invalid_evidence_ref"
  | "invalid_narrative_text"
  | "unsupported_numeric_claim"
  | "unsupported_status_claim"
  | "unsupported_classification_claim"
  | "unsupported_direction_claim"
  | "unsupported_materiality_claim"
  | "unsupported_category_claim"
  | "unsupported_region_claim"
  | "causal_claim"
  | "missing_summary_classification"
  | "invalid_movement_reference"
  | "missing_movement_note"
  | "generated_response_schema_failure";

export function resolveGeminiCommentaryTimeoutMs(
  configuredValue = process.env.GEMINI_COMMENTARY_TIMEOUT_MS,
): number {
  if (configuredValue === undefined || configuredValue.trim() === "") {
    return DEFAULT_COMMENTARY_TIMEOUT_MS;
  }
  const parsed = Number(configuredValue);
  if (!Number.isInteger(parsed)) return DEFAULT_COMMENTARY_TIMEOUT_MS;
  return Math.min(
    MAX_COMMENTARY_TIMEOUT_MS,
    Math.max(MIN_COMMENTARY_TIMEOUT_MS, parsed),
  );
}

export const GEMINI_COMMENTARY_TIMEOUT_MS = resolveGeminiCommentaryTimeoutMs();

export class VarianceCommentaryError extends Error {
  readonly kind: CommentaryFailureKind;
  readonly upstreamStatus?: number;
  readonly validationReason?: CommentaryValidationReason;

  constructor(
    kind: CommentaryFailureKind,
    upstreamStatus?: number,
    validationReason?: CommentaryValidationReason,
  ) {
    super("Variance commentary could not be generated.");
    this.name = "VarianceCommentaryError";
    this.kind = kind;
    if (
      Number.isInteger(upstreamStatus) &&
      upstreamStatus !== undefined &&
      upstreamStatus >= 100 &&
      upstreamStatus <= 599
    ) {
      this.upstreamStatus = upstreamStatus;
    }
    if (kind === "invalid_response" && validationReason) {
      this.validationReason = validationReason;
    }
  }
}

type CandidateMovement = {
  reference: string;
  groupType: "region" | "building" | "analystCategory";
  groupLabel: string;
  varianceUsd: number;
  classification: "Unfavourable" | "Favourable" | "No movement";
  materialityFlagged: boolean;
};

type GeminiModelOutput = {
  executiveSummary: string;
  executiveSummaryEvidenceRefs: string[];
  keyMovementNotes: Array<{ reference: string; commentary: string }>;
  observations: Array<{
    kind: "observed_fact" | "possible_explanation";
    narrative: string;
    evidenceRefs: string[];
  }>;
};

export type GeminiModelRequest = {
  apiKey: string;
  model: string;
  prompt: string;
  timeoutMs: number;
};

export type GeminiModelResult = {
  text: string;
  modelVersion?: string;
};

export type VarianceCommentaryDependencies = {
  getApiKey?: () => string | undefined;
  requestModel?: (request: GeminiModelRequest) => Promise<GeminiModelResult>;
};

const SYSTEM_INSTRUCTION = [
  "You write concise draft commentary for a corporate FP&A analyst.",
  "The supplied calculator values, analyst categories, classifications, materiality flags, and reconciliation statuses are authoritative and immutable.",
  "Do not calculate, recalculate, infer, alter, or restate numeric values, classifications, materiality, or reconciliation status.",
  "The application inserts supplied financial amounts into the final response. Do not include digits, amounts, percentages, ratios, or dates in any prose.",
  "Do not infer root causes, business events, project details, or trends. No raw workbook rows, source narratives, or project identifiers were supplied.",
  "Possible explanations may only describe the analyst-supplied category as a recorded label, explicitly state that the underlying cause is not established by these aggregates, and cite that category.",
  "Keep observed facts and possible explanations in separate typed entries. Cite only the supplied evidence references.",
  "Do not mention or alter reconciliation statuses in prose; they are presented separately from your draft.",
  "Return only the requested JSON object. If evidence is insufficient, state that limitation explicitly.",
].join(" ");

const MODEL_OUTPUT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "executiveSummary",
    "executiveSummaryEvidenceRefs",
    "keyMovementNotes",
    "observations",
  ],
  properties: {
    executiveSummary: { type: "string" },
    executiveSummaryEvidenceRefs: {
      type: "array",
      items: { type: "string" },
    },
    keyMovementNotes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["reference", "commentary"],
        properties: {
          reference: { type: "string" },
          commentary: { type: "string" },
        },
      },
    },
    observations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "narrative", "evidenceRefs"],
        properties: {
          kind: { type: "string", enum: ["observed_fact", "possible_explanation"] },
          narrative: { type: "string" },
          evidenceRefs: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
};

function configuredApiKey(): string | undefined {
  try {
    return getGeminiApiKey();
  } catch {
    return undefined;
  }
}

async function requestGeminiModel({
  apiKey,
  model,
  prompt,
  timeoutMs,
}: GeminiModelRequest): Promise<GeminiModelResult> {
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      retryOptions: { attempts: GEMINI_COMMENTARY_HTTP_RETRY_ATTEMPTS },
    },
  });
  const response = await client.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseJsonSchema: MODEL_OUTPUT_JSON_SCHEMA,
      temperature: 0.15,
      candidateCount: 1,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });
  return {
    text: response.text ?? "",
    modelVersion: response.modelVersion,
  };
}

function buildCandidateMovements(
  summary: VarianceCommentaryInput,
): CandidateMovement[] {
  const candidates: CandidateMovement[] = [
    ...summary.byRegion.map((item) => ({
      reference: `region:${item.region}`,
      groupType: "region" as const,
      groupLabel: item.region,
      varianceUsd: item.varianceUsd,
      classification: item.classification,
      materialityFlagged: item.materiality.flagged,
    })),
    ...summary.byBuilding.map((item) => ({
      reference: `building:${item.region}:${item.buildingGroup}`,
      groupType: "building" as const,
      groupLabel: `${item.region} · ${item.buildingGroup}`,
      varianceUsd: item.varianceUsd,
      classification: item.classification,
      materialityFlagged: item.materiality.flagged,
    })),
    ...summary.byAnalystCategory.map((item) => ({
      reference: `category:${item.analystCategory}`,
      groupType: "analystCategory" as const,
      groupLabel: item.analystCategory,
      varianceUsd: item.varianceUsd,
      classification: item.classification,
      materialityFlagged: item.materiality.flagged,
    })),
  ];

  return candidates
    .map((candidate, index) => ({ candidate, index }))
    .sort(
      (left, right) =>
        Math.abs(right.candidate.varianceUsd) -
          Math.abs(left.candidate.varianceUsd) ||
        left.index - right.index,
    )
    .slice(0, 5)
    .map(({ candidate }) => candidate);
}

function buildPrompt(
  summary: VarianceCommentaryInput,
  movements: CandidateMovement[],
): string {
  const safeEvidence = {
    comparison: summary.comparison,
    fiscalYear: summary.fiscalYear,
    currency: summary.currency,
    total: summary.total,
    reconciliation: summary.reconciliation,
    byRegion: summary.byRegion,
    byBuilding: summary.byBuilding,
    byAnalystCategory: summary.byAnalystCategory,
    candidateKeyMovements: movements.map(
      ({ reference, groupType, groupLabel, varianceUsd, classification, materialityFlagged }) => ({
        reference,
        groupType,
        groupLabel,
        varianceUsd,
        classification,
        materialityFlagged,
      }),
    ),
    allowedEvidenceRefs: [
      "summary.total",
      "summary.reconciliation",
      ...summary.byRegion.map((item) => `region:${item.region}`),
      ...summary.byBuilding.map(
        (item) => `building:${item.region}:${item.buildingGroup}`,
      ),
      ...summary.byAnalystCategory.map(
        (item) => `category:${item.analystCategory}`,
      ),
    ],
  };
  return [
    "Write a brief executive summary with one to three evidenceRefs, one short note for each supplied candidateKeyMovement, and up to four evidence-cited observations.",
    "keyMovementNotes must contain exactly one item for each candidate reference. Prose must contain no digits or numeric values.",
    "For a possible_explanation, use this exact safe wording with one cited category: The analyst-supplied [category] label may merit review; these aggregated figures do not establish an underlying cause. Do not add any specific cause.",
    "If the supplied evidence does not support a useful observation, return an empty observations array and rely on the application's fixed evidence-gap list.",
    "Evidence (JSON):",
    JSON.stringify(safeEvidence),
  ].join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectInvalidResponse(reason: CommentaryValidationReason): never {
  throw new VarianceCommentaryError("invalid_response", undefined, reason);
}

function isShortText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

const UNSUPPORTED_CAUSAL_LANGUAGE =
  /\b(?:because|caus(?:es|ed|ing)|due to|driven by|result(?:ed|s) from|as a result of|attributed to|reflects?|explain(?:s|ed)?|originates? from|stems? from|associated with|contributed to|led to)\b/i;
const RECONCILIATION_STATUS_LANGUAGE =
  /\b(?:pass(?:ed)?|fail(?:ed)?|warning|unverified|reconciliation|reconciled)\b/i;

function measuresForEvidenceRefs(
  evidenceRefs: string[],
  summary: VarianceCommentaryInput,
): VarianceCommentaryInput["total"][] {
  const measures: VarianceCommentaryInput["total"][] = [];
  for (const reference of evidenceRefs) {
    if (reference === "summary.total") {
      measures.push(summary.total);
      continue;
    }
    const region = summary.byRegion.find(
      (item) => reference === `region:${item.region}`,
    );
    if (region) {
      measures.push(region);
      continue;
    }
    const building = summary.byBuilding.find(
      (item) =>
        reference === `building:${item.region}:${item.buildingGroup}`,
    );
    if (building) {
      measures.push(building);
      continue;
    }
    const category = summary.byAnalystCategory.find(
      (item) => reference === `category:${item.analystCategory}`,
    );
    if (category) measures.push(category);
  }
  return measures;
}

function validateNarrativeText(
  value: unknown,
  maxLength: number,
  evidenceRefs: string[],
  summary: VarianceCommentaryInput,
): string {
  if (!isShortText(value, maxLength)) {
    rejectInvalidResponse("invalid_narrative_text");
  }
  if (/\d/.test(value)) rejectInvalidResponse("unsupported_numeric_claim");
  if (UNSUPPORTED_CAUSAL_LANGUAGE.test(value)) {
    rejectInvalidResponse("causal_claim");
  }
  if (RECONCILIATION_STATUS_LANGUAGE.test(value)) {
    rejectInvalidResponse("unsupported_status_claim");
  }
  const citedMeasures = measuresForEvidenceRefs(evidenceRefs, summary);
  const normalized = value.toLowerCase();
  const classificationClaims = [
    ["Unfavourable", /\bunfavourable\b/i],
    ["Favourable", /\bfavourable\b/i],
    ["No movement", /\bno movement\b/i],
  ] as const;
  for (const [classification, matcher] of classificationClaims) {
    if (
      matcher.test(value) &&
      !citedMeasures.some((measure) => measure.classification === classification)
    ) {
      rejectInvalidResponse("unsupported_classification_claim");
    }
  }
  if (
    /\b(?:positive|higher|increased|increase|rose|grew)\b/i.test(normalized) &&
    !citedMeasures.some((measure) => measure.classification === "Unfavourable")
  ) {
    rejectInvalidResponse("unsupported_direction_claim");
  }
  if (
    /\b(?:negative|lower|decreased|decrease|fell|declined|decline)\b/i.test(
      normalized,
    ) &&
    !citedMeasures.some((measure) => measure.classification === "Favourable")
  ) {
    rejectInvalidResponse("unsupported_direction_claim");
  }
  const claimsNotMaterial =
    /\b(?:not material|not materiality flagged|immaterial)\b/i.test(value);
  const claimsMaterial =
    /\bmaterial(?:ity)? flagged\b|\bmaterial movement\b/i.test(value) &&
    !claimsNotMaterial;
  if (
    claimsNotMaterial &&
    !citedMeasures.some((measure) => !measure.materiality.flagged)
  ) {
    rejectInvalidResponse("unsupported_materiality_claim");
  }
  if (claimsMaterial && !citedMeasures.some((measure) => measure.materiality.flagged)) {
    rejectInvalidResponse("unsupported_materiality_claim");
  }
  const lowerText = value.toLowerCase();
  const availableCategories = new Set(
    summary.byAnalystCategory.map((item) => item.analystCategory),
  );
  const allCategories: AnalystCategory[] = [
    "New Project",
    "Cancelled Project",
    "Timing Difference",
    "Scope Increase/Decrease",
    "FAR",
    "Others",
  ];
  for (const category of allCategories) {
    if (!lowerText.includes(category.toLowerCase())) continue;
    if (
      !availableCategories.has(category) ||
      !evidenceRefs.includes(`category:${category}`)
    ) {
      rejectInvalidResponse("unsupported_category_claim");
    }
  }
  for (const region of ["Americas", "EMEA", "APAC"] as const) {
    if (!lowerText.includes(region.toLowerCase())) continue;
    if (
      !summary.byRegion.some((item) => item.region === region) ||
      !evidenceRefs.includes(`region:${region}`)
    ) {
      rejectInvalidResponse("unsupported_region_claim");
    }
  }
  return value.trim();
}

function normalizeModelJson(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return fenced?.[1] ?? text;
}

function parseModelOutput(
  text: string,
  summary: VarianceCommentaryInput,
  movements: CandidateMovement[],
): GeminiModelOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalizeModelJson(text));
  } catch {
    throw new VarianceCommentaryError("malformed_json");
  }
  if (!isRecord(parsed)) {
    rejectInvalidResponse("invalid_structure");
  }

  const expectedKeys = [
    "executiveSummary",
    "executiveSummaryEvidenceRefs",
    "keyMovementNotes",
    "observations",
  ];
  const actualKeys = Object.keys(parsed);
  if (expectedKeys.some((key) => !actualKeys.includes(key))) {
    rejectInvalidResponse("missing_field");
  }
  if (actualKeys.some((key) => !expectedKeys.includes(key))) {
    rejectInvalidResponse("extra_field");
  }
  if (
    !Array.isArray(parsed.keyMovementNotes) ||
    !Array.isArray(parsed.executiveSummaryEvidenceRefs) ||
    parsed.executiveSummaryEvidenceRefs.length < 1 ||
    parsed.executiveSummaryEvidenceRefs.length > 3 ||
    !Array.isArray(parsed.observations) ||
    parsed.observations.length > 4
  ) {
    rejectInvalidResponse("invalid_structure");
  }
  if (parsed.keyMovementNotes.length !== movements.length) {
    rejectInvalidResponse(
      parsed.keyMovementNotes.length < movements.length
        ? "missing_movement_note"
        : "invalid_structure",
    );
  }

  const allowedEvidenceRefs = new Set([
    "summary.total",
    "summary.reconciliation",
    ...summary.byRegion.map((item) => `region:${item.region}`),
    ...summary.byBuilding.map(
      (item) => `building:${item.region}:${item.buildingGroup}`,
    ),
    ...summary.byAnalystCategory.map(
      (item) => `category:${item.analystCategory}`,
    ),
  ]);
  if (
    parsed.executiveSummaryEvidenceRefs.some(
      (reference) =>
        typeof reference !== "string" || !allowedEvidenceRefs.has(reference),
    )
  ) {
    rejectInvalidResponse("invalid_evidence_ref");
  }
  const executiveSummaryEvidenceRefs =
    parsed.executiveSummaryEvidenceRefs as string[];
  const executiveSummary = validateNarrativeText(
    parsed.executiveSummary,
    480,
    executiveSummaryEvidenceRefs,
    summary,
  );
  if (
    !executiveSummary
      .toLowerCase()
      .includes(summary.total.classification.toLowerCase())
  ) {
    rejectInvalidResponse("missing_summary_classification");
  }

  const expectedMovementRefs = new Set(movements.map((item) => item.reference));
  const usedMovementRefs = new Set<string>();
  const keyMovementNotes = parsed.keyMovementNotes.map((rawItem) => {
    if (!isRecord(rawItem)) {
      rejectInvalidResponse("invalid_structure");
    }
    const movementKeys = Object.keys(rawItem);
    if (["reference", "commentary"].some((key) => !movementKeys.includes(key))) {
      rejectInvalidResponse("missing_field");
    }
    if (movementKeys.some((key) => !["reference", "commentary"].includes(key))) {
      rejectInvalidResponse("extra_field");
    }
    if (
      !isShortText(rawItem.reference, 120) ||
      !expectedMovementRefs.has(rawItem.reference) ||
      usedMovementRefs.has(rawItem.reference)
    ) {
      rejectInvalidResponse("invalid_movement_reference");
    }
    usedMovementRefs.add(rawItem.reference);
    return {
      reference: rawItem.reference,
      commentary: validateNarrativeText(
        rawItem.commentary,
        220,
        [rawItem.reference],
        summary,
      ),
    };
  });
  if (usedMovementRefs.size !== expectedMovementRefs.size) {
    rejectInvalidResponse("missing_movement_note");
  }

  const allowedCategories = new Set(
    summary.byAnalystCategory.map((item) => item.analystCategory),
  );
  const observations = parsed.observations.map((rawItem) => {
    if (!isRecord(rawItem)) {
      rejectInvalidResponse("invalid_structure");
    }
    const observationKeys = Object.keys(rawItem);
    if (
      ["kind", "narrative", "evidenceRefs"].some(
        (key) => !observationKeys.includes(key),
      )
    ) {
      rejectInvalidResponse("missing_field");
    }
    if (
      observationKeys.some(
        (key) => !["kind", "narrative", "evidenceRefs"].includes(key),
      )
    ) {
      rejectInvalidResponse("extra_field");
    }
    if (
      (rawItem.kind !== "observed_fact" &&
        rawItem.kind !== "possible_explanation") ||
      !Array.isArray(rawItem.evidenceRefs) ||
      rawItem.evidenceRefs.length < 1 ||
      rawItem.evidenceRefs.length > 3
    ) {
      rejectInvalidResponse("invalid_structure");
    }
    if (
      rawItem.evidenceRefs.some(
        (reference) =>
          typeof reference !== "string" || !allowedEvidenceRefs.has(reference),
      )
    ) {
      rejectInvalidResponse("invalid_evidence_ref");
    }
    const evidenceRefs = rawItem.evidenceRefs as string[];
    let narrative = validateNarrativeText(
      rawItem.narrative,
      240,
      evidenceRefs,
      summary,
    );
    if (rawItem.kind === "possible_explanation") {
      const referencedCategories = evidenceRefs
        .filter((reference) => reference.startsWith("category:"))
        .map((reference) => reference.slice("category:".length))
        .filter((category) => allowedCategories.has(category as AnalystCategory));
      if (referencedCategories.length !== 1) {
        rejectInvalidResponse("unsupported_category_claim");
      }
      const expectedNarrative =
        `The analyst-supplied ${referencedCategories[0]} label may merit review; ` +
        "these aggregated figures do not establish an underlying cause.";
      if (narrative !== expectedNarrative) narrative = expectedNarrative;
    }
    return {
      kind: rawItem.kind as GeminiModelOutput["observations"][number]["kind"],
      narrative,
      evidenceRefs,
    };
  });

  return {
    executiveSummary,
    executiveSummaryEvidenceRefs,
    keyMovementNotes,
    observations,
  };
}

function isTimeoutError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  if (
    error.name === "TimeoutError" ||
    error.name === "AbortError" ||
    error.code === "ABORT_ERR"
  ) {
    return true;
  }
  return isRecord(error.cause) &&
    (error.cause.name === "TimeoutError" ||
      error.cause.name === "AbortError" ||
      error.cause.code === "ABORT_ERR");
}

function getUpstreamHttpStatus(error: unknown): number | undefined {
  if (!isRecord(error)) return undefined;
  const response = isRecord(error.response) ? error.response : undefined;
  const cause = isRecord(error.cause) ? error.cause : undefined;
  const candidates = [
    error.status,
    error.statusCode,
    response?.status,
    cause?.status,
    cause?.statusCode,
  ];
  return candidates.find(
    (candidate): candidate is number =>
      typeof candidate === "number" &&
      Number.isInteger(candidate) &&
      candidate >= 100 &&
      candidate <= 599,
  );
}

function providerFailure(error: unknown): VarianceCommentaryError {
  const upstreamStatus = getUpstreamHttpStatus(error);
  if (upstreamStatus === 429) {
    return new VarianceCommentaryError("provider_rate_limited", upstreamStatus);
  }
  if (upstreamStatus !== undefined && upstreamStatus >= 500) {
    return new VarianceCommentaryError("provider_http_5xx", upstreamStatus);
  }
  if (upstreamStatus !== undefined && upstreamStatus >= 400) {
    return new VarianceCommentaryError("provider_http_4xx", upstreamStatus);
  }
  return new VarianceCommentaryError("provider_transport_error");
}

export async function generateVarianceCommentary(
  summary: VarianceCommentaryInput,
  dependencies: VarianceCommentaryDependencies = {},
): Promise<VarianceCommentaryResponse> {
  const getApiKey = dependencies.getApiKey ?? configuredApiKey;
  const apiKey = getApiKey()?.trim();
  if (!apiKey) {
    throw new VarianceCommentaryError("not_configured");
  }

  const movements = buildCandidateMovements(summary);
  const requestModel = dependencies.requestModel ?? requestGeminiModel;
  let modelResult: GeminiModelResult;
  try {
    modelResult = await requestModel({
      apiKey,
      model: GEMINI_COMMENTARY_MODEL,
      prompt: buildPrompt(summary, movements),
      timeoutMs: GEMINI_COMMENTARY_TIMEOUT_MS,
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new VarianceCommentaryError("timeout");
    }
    throw providerFailure(error);
  }

  const narrative = parseModelOutput(modelResult.text, summary, movements);
  const notesByReference = new Map(
    narrative.keyMovementNotes.map((item) => [item.reference, item.commentary]),
  );
  const response = {
    executiveSummary: narrative.executiveSummary,
    executiveSummaryEvidenceRefs: narrative.executiveSummaryEvidenceRefs,
    keyMovements: movements.map((item) => ({
      groupType: item.groupType,
      groupLabel: item.groupLabel,
      varianceUsd: item.varianceUsd,
      classification: item.classification,
      materialityFlagged: item.materialityFlagged,
      evidenceRefs: [item.reference],
      commentary: notesByReference.get(item.reference) ?? "",
    })),
    observations: narrative.observations,
    evidenceGaps: [
      "Monthly-by-month results were not included in this summary.",
      "Project identifiers, building names, workbook rows, and source narratives were excluded.",
      "Aggregate totals do not establish an underlying business cause.",
    ],
    analystReviewRequired: true as const,
    model: {
      provider: "Google Gemini" as const,
      model: GEMINI_COMMENTARY_MODEL,
      modelVersion: modelResult.modelVersion ?? GEMINI_COMMENTARY_MODEL,
    },
  };

  const validated = GenerateVarianceCommentaryResponse.safeParse(response);
  if (!validated.success) {
    rejectInvalidResponse("generated_response_schema_failure");
  }
  return validated.data;
}
