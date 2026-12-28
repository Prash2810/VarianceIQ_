import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import { after, before, test } from "node:test";

let serverProcess: ChildProcess | undefined;
let apiUrl = "";

interface ResponseMeasure {
  currentFy2026Usd: number;
  comparisonFy2026Usd: number;
  varianceUsd: number;
  classification: string;
  relativeVariancePercent: number | null;
  materiality: {
    relativeFlag: boolean | null;
    flagged: boolean;
  };
}

interface ApiResponseBody {
  error?: string;
  details?: string[];
  fiscalYear?: number;
  currency?: string;
  result?: {
    comparison: string;
    total: ResponseMeasure;
    byRegion: Array<ResponseMeasure & { region: string }>;
    byBuilding: Array<ResponseMeasure & { building: string }>;
    byAnalystCategory: Array<ResponseMeasure & { analystCategory: string }>;
    byProject: Array<ResponseMeasure & { analystCategory: string }>;
  };
}

async function readJson(response: Response): Promise<ApiResponseBody> {
  return (await response.json()) as ApiResponseBody;
}

async function getAvailablePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Could not allocate a local test port.");
  }
  const port = address.port;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

function syntheticRequest(
  comparison:
    | "Current Forecast vs Prior Month Forecast"
    | "Current Forecast vs Approved Budget",
) {
  return {
    comparison,
    projects: [
      {
        projectId: "synthetic-project-001",
        project: "Synthetic building renewal",
        region: "Americas",
        building: "Synthetic Building A",
        analystCategory: "Timing Difference",
        current: {
          actualsJanOct: Array(10).fill(1_000),
          forecastNovDec: [1_250, 1_250],
        },
        comparisonMonthlyValues: Array(12).fill(1_000),
      },
    ],
  };
}

async function postJson(body: unknown): Promise<Response> {
  return fetch(`${apiUrl}/api/variance/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

before(async () => {
  const port = await getAvailablePort();
  apiUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(
    process.execPath,
    ["--enable-source-maps", "dist/index.mjs"],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: "production",
      },
      stdio: "ignore",
    },
  );

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (serverProcess.exitCode !== null) {
      throw new Error("API server exited before the test suite started.");
    }
    try {
      const response = await fetch(`${apiUrl}/api/healthz`);
      if (response.ok) return;
    } catch {
      // The process may need a brief moment to bind its test port.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  serverProcess.kill("SIGKILL");
  throw new Error("API server did not become ready for integration tests.");
});

after(async () => {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  serverProcess.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => serverProcess?.once("exit", () => resolve())),
    new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
  ]);
  if (serverProcess.exitCode === null) serverProcess.kill("SIGKILL");
});

test("analyzes the prior-month forecast comparison and returns groupings", async () => {
  const response = await postJson(
    syntheticRequest("Current Forecast vs Prior Month Forecast"),
  );
  const payload = await readJson(response);

  assert.equal(response.status, 200);
  assert.equal(payload.fiscalYear, 2026);
  assert.equal(payload.currency, "USD");
  assert.equal(
    payload.result?.comparison,
    "Current Forecast vs Prior Month Forecast",
  );
  assert.equal(payload.result?.total.currentFy2026Usd, 12_500);
  assert.equal(payload.result?.total.comparisonFy2026Usd, 12_000);
  assert.equal(payload.result?.total.varianceUsd, 500);
  assert.equal(payload.result?.total.classification, "Unfavourable");
  assert.equal(payload.result?.byRegion[0]?.region, "Americas");
  assert.equal(payload.result?.byBuilding[0]?.building, "Synthetic Building A");
  assert.equal(
    payload.result?.byAnalystCategory[0]?.analystCategory,
    "Timing Difference",
  );
  assert.equal(
    payload.result?.byProject[0]?.analystCategory,
    "Timing Difference",
  );
});

test("analyzes the approved-budget comparison", async () => {
  const request = syntheticRequest("Current Forecast vs Approved Budget");
  request.projects[0].comparisonMonthlyValues = Array(12).fill(900);
  const response = await postJson(request);
  const payload = await readJson(response);

  assert.equal(response.status, 200);
  assert.equal(payload.result?.comparison, "Current Forecast vs Approved Budget");
  assert.equal(payload.result?.total.comparisonFy2026Usd, 10_800);
  assert.equal(payload.result?.total.varianceUsd, 1_700);
});

test("rejects missing actual and forecast months", async () => {
  const request = syntheticRequest("Current Forecast vs Prior Month Forecast");
  request.projects[0].current.actualsJanOct.pop();
  const response = await postJson(request);
  const payload = await readJson(response);

  assert.equal(response.status, 400);
  assert.equal(payload.error, "Invalid variance analysis request.");
  assert.ok(payload.details?.some((detail) => detail.includes("actualsJanOct")));
});

test("rejects unsupported comparison and analyst category values", async () => {
  const invalidComparison = syntheticRequest(
    "Current Forecast vs Prior Month Forecast",
  );
  invalidComparison.comparison = "Current Forecast vs Latest" as
    | "Current Forecast vs Prior Month Forecast"
    | "Current Forecast vs Approved Budget";
  assert.equal((await postJson(invalidComparison)).status, 400);

  const invalidCategory = syntheticRequest(
    "Current Forecast vs Prior Month Forecast",
  );
  invalidCategory.projects[0].analystCategory = "AI Reclassified" as
    | "New Project"
    | "Cancelled Project"
    | "Timing Difference"
    | "Scope Increase/Decrease"
    | "FAR"
    | "Others";
  assert.equal((await postJson(invalidCategory)).status, 400);
});

test("rejects malformed monthly values and non-finite JSON numbers", async () => {
  const malformed = syntheticRequest(
    "Current Forecast vs Prior Month Forecast",
  );
  malformed.projects[0].current.actualsJanOct[0] =
    "not-a-number" as unknown as number;
  assert.equal((await postJson(malformed)).status, 400);

  const nonFinite = JSON.stringify(
    syntheticRequest("Current Forecast vs Prior Month Forecast"),
  ).replace('"actualsJanOct":[1000', '"actualsJanOct":[1e400');
  const response = await fetch(`${apiUrl}/api/variance/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: nonFinite,
  });
  assert.equal(response.status, 400);
});

test("handles zero comparison values without division by zero", async () => {
  const request = syntheticRequest("Current Forecast vs Prior Month Forecast");
  request.projects[0].current.actualsJanOct = Array(10).fill(0);
  request.projects[0].current.forecastNovDec = [0, 0];
  request.projects[0].comparisonMonthlyValues = Array(12).fill(0);

  const response = await postJson(request);
  const payload = await readJson(response);
  assert.equal(response.status, 200);
  assert.equal(payload.result?.total.relativeVariancePercent, 0);
  assert.equal(payload.result?.total.materiality.relativeFlag, false);
  assert.equal(payload.result?.total.materiality.flagged, false);
});

test("requires JSON and enforces the request-size limit", async () => {
  const wrongContentType = await fetch(`${apiUrl}/api/variance/analyze`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify(
      syntheticRequest("Current Forecast vs Prior Month Forecast"),
    ),
  });
  assert.equal(wrongContentType.status, 415);

  const oversized = {
    ...syntheticRequest("Current Forecast vs Prior Month Forecast"),
    unused: "x".repeat(70_000),
  };
  const tooLargeResponse = await postJson(oversized);
  assert.equal(tooLargeResponse.status, 413);

  const malformedJson = await fetch(`${apiUrl}/api/variance/analyze`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"comparison":',
  });
  assert.equal(malformedJson.status, 400);
});
