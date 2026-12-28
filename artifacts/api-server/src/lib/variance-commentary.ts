import { GoogleGenAI } from "@google/genai";
import {
  GenerateVarianceCommentaryResponse,
  type VarianceCommentaryInput,
  type VarianceCommentaryResponse,
} from "@workspace/api-zod";
import { getGeminiApiKey } from "./gemini-config.ts";

export const GEMINI_COMMENTARY_MODEL = "gemini-4-hydrogen";
export const GEMINI_COMMENTARY_TIMEOUT_MS = 12_000;
const MAX_OUTPUT_TOKENS = 512;

type CommentaryFailureKind =
  | "not_configured"
  | "invalid_response"
  | "timeout"
  | "rate_limited"
  | "unavailable";

export class VarianceCommentaryError extends Error {
  constructor(readonly kind: CommentaryFailureKind) {
    super("Variance commentary could not be generated.");
    this.name = "VarianceCommentaryError";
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
  type: "OBJECT",
  additionalProperties: false,
  required: ["executiveSummary", "keyMovementNotes", "observations"],
  properties: {
    executiveSummary: { type: "STRING" },
    keyMovementNotes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        additionalProperties: false,
        required: ["reference", "commentary"],
        properties: {
          reference: { type: "STRING" },
          commentary: { type: "STRING" },
        },
      },
    },
    observations: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        additionalProperties: false,
        required: ["kind", "narrative", "evidenceRefs"],
        properties: {
          kind: { type: "STRING", enum: ["observed_fact", "possible_explanation"] },
          narrative: { type: "STRING" },
          evidenceRefs: { type: "ARRAY", items: { type: "STRING" } },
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
  const client = new GoogleGenAI({ apiKey });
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
    "Write a brief executive summary, one short note for each supplied candidateKeyMovement, and up to four evidence-cited observations.",
    "keyMovementNotes must contain exactly one item for each candidate reference. Prose must contain no digits or numeric values.",
    "For possible_explanation observations, only state that an analyst-supplied category is recorded and that its underlying cause cannot be confirmed from these aggregates.",
    "If the supplied evidence does not support a useful observation, return an empty observations array and rely on the application's fixed evidence-gap list.",
    "Evidence (JSON):",
    JSON.stringify(safeEvidence),
  ].join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isShortText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

const UNSUPPORTED_CAUSAL_LANGUAGE =
  /\b(?:because|caused by|due to|driven by|resulted from|attributed to|reflects?|explains?|originates? from|stems? from|associated with)\b/i;

function validateNarrativeText(value: unknown, maxLength: number): string {
  if (!isShortText(value, maxLength) || /\d/.test(value)) {
    throw new VarianceCommentaryError("invalid_response");
  }
  if (UNSUPPORTED_CAUSAL_LANGUAGE.test(value)) {
    throw new VarianceCommentaryError("invalid_response");
  }
  return value.trim();
}

function parseModelOutput(
  text: string,
  summary: VarianceCommentaryInput,
  movements: CandidateMovement[],
): GeminiModelOutput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new VarianceCommentaryError("invalid_response");
  }
  if (!isRecord(parsed)) {
    throw new VarianceCommentaryError("invalid_response");
  }

  const expectedKeys = ["executiveSummary", "keyMovementNotes", "observations"];
  if (
    Object.keys(parsed).length !== expectedKeys.length ||
    Object.keys(parsed).some((key) => !expectedKeys.includes(key)) ||
    !Array.isArray(parsed.keyMovementNotes) ||
    parsed.keyMovementNotes.length !== movements.length ||
    !Array.isArray(parsed.observations) ||
    parsed.observations.length > 4
  ) {
    throw new VarianceCommentaryError("invalid_response");
  }

  const executiveSummary = validateNarrativeText(parsed.executiveSummary, 480);
  if (
    !executiveSummary
      .toLowerCase()
      .includes(summary.total.classification.toLowerCase())
  ) {
    throw new VarianceCommentaryError("invalid_response");
  }

  const expectedMovementRefs = new Set(movements.map((item) => item.reference));
  const usedMovementRefs = new Set<string>();
  const keyMovementNotes = parsed.keyMovementNotes.map((rawItem) => {
    if (
      !isRecord(rawItem) ||
      Object.keys(rawItem).length !== 2 ||
      !isShortText(rawItem.reference, 120) ||
      !expectedMovementRefs.has(rawItem.reference) ||
      usedMovementRefs.has(rawItem.reference)
    ) {
      throw new VarianceCommentaryError("invalid_response");
    }
    usedMovementRefs.add(rawItem.reference);
    return {
      reference: rawItem.reference,
      commentary: validateNarrativeText(rawItem.commentary, 220),
    };
  });
  if (usedMovementRefs.size !== expectedMovementRefs.size) {
    throw new VarianceCommentaryError("invalid_response");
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
  const allowedCategories = new Set(
    summary.byAnalystCategory.map((item) => item.analystCategory),
  );
  const observations = parsed.observations.map((rawItem) => {
    if (
      !isRecord(rawItem) ||
      Object.keys(rawItem).length !== 3 ||
      (rawItem.kind !== "observed_fact" &&
        rawItem.kind !== "possible_explanation") ||
      !Array.isArray(rawItem.evidenceRefs) ||
      rawItem.evidenceRefs.length < 1 ||
      rawItem.evidenceRefs.length > 3 ||
      rawItem.evidenceRefs.some(
        (reference) =>
          typeof reference !== "string" || !allowedEvidenceRefs.has(reference),
      )
    ) {
      throw new VarianceCommentaryError("invalid_response");
    }
    const narrative = validateNarrativeText(rawItem.narrative, 240);
    if (rawItem.kind === "possible_explanation") {
      const categoryReference = rawItem.evidenceRefs.some(
        (reference) =>
          typeof reference === "string" &&
          [...allowedCategories].some(
            (category) => reference === `category:${category}`,
          ),
      );
      const categoryMentioned = [...allowedCategories].some((category) =>
        narrative.toLowerCase().includes(category.toLowerCase()),
      );
      const uncertaintyQualified =
        /\b(?:may|might|possible|cannot|not established|not confirmed|insufficient)\b/i.test(
          narrative,
        );
      if (!categoryReference || !categoryMentioned || !uncertaintyQualified) {
        throw new VarianceCommentaryError("invalid_response");
      }
    }
    return {
      kind: rawItem.kind,
      narrative,
      evidenceRefs: rawItem.evidenceRefs as string[],
    };
  });

  return { executiveSummary, keyMovementNotes, observations };
}

function isTimeoutError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  return error.name === "TimeoutError" || error.name === "AbortError";
}

function isRateLimitError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  return error.status === 429 || error.code === 429;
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
    if (isRateLimitError(error)) {
      throw new VarianceCommentaryError("rate_limited");
    }
    throw new VarianceCommentaryError("unavailable");
  }

  const narrative = parseModelOutput(modelResult.text, summary, movements);
  const notesByReference = new Map(
    narrative.keyMovementNotes.map((item) => [item.reference, item.commentary]),
  );
  const response = {
    executiveSummary: narrative.executiveSummary,
    keyMovements: movements.map((item) => ({
      groupType: item.groupType,
      groupLabel: item.groupLabel,
      varianceUsd: item.varianceUsd,
      classification: item.classification,
      materialityFlagged: item.materialityFlagged,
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
    throw new VarianceCommentaryError("invalid_response");
  }
  return validated.data;
}
