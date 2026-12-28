import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { after, before, beforeEach, test } from "node:test";
import type { createApiApp as CreateApiApp } from "../../app.ts";
import type {
  WorkbookSubmissionRecord,
  WorkbookSubmissionStore,
} from "../../lib/workbook-submission-store.ts";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const REFERENCE_PATH = path.resolve(
  process.cwd(),
  "../../attached_assets/VarianceIQ_FY2026_Synthetic_Depreciation_Dataset_v3_1798456067923.xlsx",
);

let server: ReturnType<typeof createServer> | undefined;
let createApiApp: typeof CreateApiApp;
let apiUrl = "";
let referenceWorkbook = Buffer.alloc(0);
let savedRecord: WorkbookSubmissionRecord | null = null;
let failSave = false;
let failRead = false;

const testSubmissionStore: WorkbookSubmissionStore = {
  async save(input) {
    if (failSave) throw new Error("Synthetic persistence write failure.");
    savedRecord = { ...input, reviewStatus: "pending_unreviewed" };
    return savedRecord;
  },
  async latest() {
    if (failRead) throw new Error("Synthetic persistence read failure.");
    return savedRecord;
  },
};

interface WorkbookIssue {
  sheet: string;
  row: number | null;
  column: string | null;
  code: string;
  message: string;
}

interface UploadResponse {
  error?: string;
  code?: string;
  issues?: WorkbookIssue[];
  fiscalYear?: number;
  currency?: string;
  dataSource?: string;
  persisted?: boolean;
  submissionId?: string;
  filename?: string;
  createdAt?: string;
  updatedAt?: string;
  reviewStatus?: string;
  comparison?: string;
  analysis?: ComparisonResult;
  comparisonAnalyses?: {
    priorMonthForecast: ComparisonResult;
    approvedBudget: ComparisonResult;
  };
  monthlyTrend?: Array<{
    month: string;
    byRegion: Array<{
      region: string;
      currentForecastUsd: number;
      priorMonthForecastUsd: number;
      approvedBudgetUsd: number;
    }>;
  }>;
  validation?: {
    status: string;
    sourceRowsCurrent: number;
    sourceRowsPrior: number;
    analysisRecords: number;
    farAssetsMerged: number;
    unlinkedAs1AssetsClassifiedFar: number;
    warnings: string[];
  };
  reconciliation?: {
    status: string;
    dollarControlStatus: string;
    farStatus: string;
    percentageStatus: string;
    percentageDetail: string;
    sourceTotals: {
      currentFy2026Usd: number;
      priorFy2026Usd: number;
      budgetFy2026Usd: number;
      currentVsPriorUsd: number;
      currentVsBudgetUsd: number;
    };
    controlTotals: {
      currentFy2026Usd: number;
      priorFy2026Usd: number;
      budgetFy2026Usd: number;
      currentVsPriorUsd: number;
      currentVsBudgetUsd: number;
    };
    differences: Record<string, number>;
    byBuilding: Array<{
      status: string;
      differences: Record<string, number>;
    }>;
    qaChecks: Array<{
      check: string;
      reportedStatus: string;
      computedStatus: string;
      detail: string;
      differenceUsd?: number | null;
    }>;
    scenarioChecks: Array<{
      check: string;
      reportedStatus: string;
      computedStatus: string;
    }>;
    farChecks: Array<{
      projectId: string;
      assetId: string;
      computedStatus: string;
    }>;
  };
  recordLineage?: Array<{
    projectId: string;
    sourceSchedules: string[];
    sourceRecordIds: string[];
    linkedProjectIds: string[];
  }>;
}

interface ComparisonResult {
    comparison: string;
    total: {
      currentFy2026Usd: number;
      comparisonFy2026Usd: number;
      varianceUsd: number;
      classification: string;
      materiality: {
        absoluteFlag: boolean;
        relativeFlag: boolean | null;
        flagged: boolean;
      };
    };
    byProject: Array<{
      projectId: string;
      currentFy2026Usd: number;
      comparisonFy2026Usd: number;
    }>;
    byBuilding?: Array<{ building: string }>;
    byRegion?: Array<{ region: string; varianceUsd: number }>;
    byAnalystCategory?: Array<{
      analystCategory: string;
      currentFy2026Usd: number;
      comparisonFy2026Usd: number;
      varianceUsd: number;
    }>;
    byRegionAndAnalystCategory?: Array<{
      region: string;
      analystCategory: string;
      varianceUsd: number;
    }>;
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

function createForm(
  file: Uint8Array,
  comparison = "Current Forecast vs Prior Month Forecast",
  filename = "VarianceIQ_FY2026_Synthetic_Depreciation_Dataset_v3.xlsx",
  mimeType = XLSX_MIME,
): FormData {
  const form = new FormData();
  const fileCopy = new Uint8Array(file.byteLength);
  fileCopy.set(file);
  form.append("file", new Blob([fileCopy.buffer], { type: mimeType }), filename);
  form.append("comparison", comparison);
  return form;
}

async function postWorkbook(
  file: Uint8Array,
  comparison?: string,
  filename?: string,
  mimeType?: string,
): Promise<Response> {
  return fetch(`${apiUrl}/api/variance/workbook/analyze`, {
    method: "POST",
    body: createForm(file, comparison, filename, mimeType),
  });
}

async function readBody(response: Response): Promise<UploadResponse> {
  return (await response.json()) as UploadResponse;
}

async function readWorkbook(): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const excelBuffer = Buffer.from(
    referenceWorkbook,
  ) as unknown as Parameters<typeof workbook.xlsx.load>[0];
  await workbook.xlsx.load(excelBuffer, { ignoreNodes: ["tableParts"] });
  return workbook;
}

async function writeWorkbook(workbook: ExcelJS.Workbook): Promise<Buffer> {
  const result = await workbook.xlsx.writeBuffer();
  return Buffer.from(result);
}

function columnNumber(
  worksheet: ExcelJS.Worksheet,
  header: string,
): number {
  const headerRow = worksheet.getRow(1);
  for (let column = 1; column <= headerRow.cellCount; column += 1) {
    if (headerRow.getCell(column).value === header) return column;
  }
  throw new Error(`Test fixture is missing ${worksheet.name}.${header}.`);
}

function rowByIdentifier(
  worksheet: ExcelJS.Worksheet,
  idColumn: string,
  id: string,
): ExcelJS.Row {
  const idNumber = columnNumber(worksheet, idColumn);
  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    if (row.getCell(idNumber).value === id) return row;
  }
  throw new Error(`${worksheet.name} does not contain ${id}.`);
}

function monthlySum(
  worksheet: ExcelJS.Worksheet,
  row: ExcelJS.Row,
): number {
  return [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ].reduce((sum, month) => {
    const value = row.getCell(columnNumber(worksheet, month)).value;
    if (typeof value !== "number") {
      throw new Error(`${worksheet.name}.${month} is not numeric in the fixture.`);
    }
    return sum + value;
  }, 0);
}

function monthlySourceTotalByRegion(
  workbook: ExcelJS.Workbook,
  sheetNames: readonly string[],
  region: string,
  month: string,
): number {
  return sheetNames.reduce((scheduleTotal, sheetName) => {
    const worksheet = workbook.getWorksheet(sheetName);
    if (!worksheet) throw new Error(`Test fixture is missing ${sheetName}.`);
    const regionColumn = columnNumber(worksheet, "Region");
    const monthColumn = columnNumber(worksheet, month);
    let total = scheduleTotal;
    for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
      const row = worksheet.getRow(rowNumber);
      if (row.getCell(regionColumn).value !== region) continue;
      const value = row.getCell(monthColumn).value;
      if (typeof value !== "number") {
        throw new Error(`${sheetName}.${month} is not numeric in the fixture.`);
      }
      total += value;
    }
    return total;
  }, 0);
}

before(async () => {
  referenceWorkbook = await readFile(REFERENCE_PATH);
  const port = await getAvailablePort();
  apiUrl = `http://127.0.0.1:${port}`;
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  // @ts-expect-error The bundle is generated by the test script immediately before execution.
  const builtApi = await import("../../../dist/index.mjs") as {
    createApiApp: typeof CreateApiApp;
  };
  createApiApp = builtApi.createApiApp;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  server = createServer(
    createApiApp({ workbookSubmissionStore: testSubmissionStore }),
  );
  await new Promise<void>((resolve, reject) => {
    server?.once("error", reject);
    server?.listen(port, "127.0.0.1", resolve);
  });
  const response = await fetch(`${apiUrl}/api/healthz`);
  assert.equal(response.status, 200);
});

beforeEach(() => {
  savedRecord = null;
  failSave = false;
  failRead = false;
});

after(async () => {
  if (!server?.listening) return;
  const activeServer = server;
  await new Promise<void>((resolve, reject) => {
    activeServer.close((error) => (error ? reject(error) : resolve()));
  });
});

test("analyzes the exact v3 workbook against the prior-month forecast", async () => {
  const response = await postWorkbook(referenceWorkbook);
  const body = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.fiscalYear, 2026);
  assert.equal(body.currency, "USD");
  assert.equal(body.dataSource, "uploaded-workbook");
  assert.equal(body.persisted, true);
  assert.ok(body.submissionId);
  assert.equal(body.reviewStatus, "pending_unreviewed");
  assert.equal(
    body.comparison,
    "Current Forecast vs Prior Month Forecast",
  );
  assert.equal(
    body.analysis?.comparison,
    "Current Forecast vs Prior Month Forecast",
  );
  assert.equal(body.analysis?.total.currentFy2026Usd, 2_370_946.29);
  assert.equal(body.analysis?.total.comparisonFy2026Usd, 2_365_546.14);
  assert.equal(body.analysis?.total.varianceUsd, 5_400.15);
  assert.equal(body.analysis?.total.classification, "Unfavourable");
  assert.equal(body.analysis?.total.materiality.absoluteFlag, false);
  assert.equal(body.analysis?.total.materiality.relativeFlag, false);
  assert.equal(
    body.comparisonAnalyses?.priorMonthForecast.total.varianceUsd,
    5_400.15,
  );
  assert.equal(
    body.comparisonAnalyses?.approvedBudget.total.varianceUsd,
    -32_550.26,
  );
  assert.equal(
    body.comparisonAnalyses?.approvedBudget.byAnalystCategory?.length,
    6,
  );
  assert.ok(
    (body.comparisonAnalyses?.approvedBudget.byRegionAndAnalystCategory?.length ?? 0) >
      0 &&
      (body.comparisonAnalyses?.approvedBudget.byRegionAndAnalystCategory?.length ?? 0) <=
        18,
  );
  assert.equal(body.monthlyTrend?.length, 12);
  assert.deepEqual(
    body.monthlyTrend?.map((point) => point.month),
    ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  );
  assert.ok(body.monthlyTrend?.every((point) => point.byRegion.length === 3));
  const monthlyTotal = (
    key: "currentForecastUsd" | "priorMonthForecastUsd" | "approvedBudgetUsd",
  ) =>
    Math.round(
      (body.monthlyTrend?.reduce(
        (yearTotal, point) =>
          yearTotal +
          point.byRegion.reduce((monthTotal, group) => monthTotal + group[key], 0),
        0,
      ) ?? 0) * 100,
    ) / 100;
  assert.equal(monthlyTotal("currentForecastUsd"), 2_370_946.29);
  assert.equal(monthlyTotal("priorMonthForecastUsd"), 2_365_546.14);
  assert.equal(monthlyTotal("approvedBudgetUsd"), 2_403_496.55);
  const sourceWorkbook = await readWorkbook();
  const sourceSchedules = {
    current: ["AS1_Current", "AS2_Current", "AS3_Current"],
    prior: ["AS1_Prior", "AS2_Prior", "AS3_Prior"],
    budget: ["Budget_AS1", "Budget_AS2", "Budget_AS3"],
  } as const;
  for (const point of body.monthlyTrend ?? []) {
    for (const group of point.byRegion) {
      assert.equal(
        Math.round(group.currentForecastUsd * 100),
        Math.round(monthlySourceTotalByRegion(
          sourceWorkbook,
          sourceSchedules.current,
          group.region,
          point.month,
        ) * 100),
      );
      assert.equal(
        Math.round(group.priorMonthForecastUsd * 100),
        Math.round(monthlySourceTotalByRegion(
          sourceWorkbook,
          sourceSchedules.prior,
          group.region,
          point.month,
        ) * 100),
      );
      assert.equal(
        Math.round(group.approvedBudgetUsd * 100),
        Math.round(monthlySourceTotalByRegion(
          sourceWorkbook,
          sourceSchedules.budget,
          group.region,
          point.month,
        ) * 100),
      );
    }
  }
  assert.equal(body.validation?.sourceRowsCurrent, 77);
  assert.equal(body.validation?.analysisRecords, 73);
  assert.equal(body.validation?.farAssetsMerged, 4);
  assert.equal(body.validation?.unlinkedAs1AssetsClassifiedFar, 22);

  assert.equal(body.reconciliation?.sourceTotals.currentFy2026Usd, 2_370_946.29);
  assert.equal(body.reconciliation?.sourceTotals.priorFy2026Usd, 2_365_546.14);
  assert.equal(body.reconciliation?.sourceTotals.budgetFy2026Usd, 2_403_496.55);
  assert.equal(body.reconciliation?.sourceTotals.currentVsPriorUsd, 5_400.15);
  assert.equal(body.reconciliation?.sourceTotals.currentVsBudgetUsd, -32_550.26);
  assert.ok(
    Object.values(body.reconciliation?.differences ?? {}).every(
      (difference) => Math.abs(difference) <= 0.01,
    ),
  );
  assert.ok(
    body.reconciliation?.byBuilding.every(
      (building) =>
        building.status === "PASS" &&
        Object.values(building.differences).every(
          (difference) => Math.abs(difference) <= 0.01,
        ),
    ),
  );
  assert.equal(body.reconciliation?.status, "WARNING");
  assert.equal(body.reconciliation?.dollarControlStatus, "PASS");
  assert.equal(body.reconciliation?.farStatus, "PASS");
  assert.equal(body.reconciliation?.percentageStatus, "UNVERIFIED");
  assert.match(body.reconciliation?.percentageDetail ?? "", /columns I .* and K .* finite numbers only/);
  assert.ok(
    body.reconciliation?.qaChecks.some(
      (check) =>
        check.check.startsWith("Current FY2026") &&
        check.reportedStatus === "PASS" &&
        check.computedStatus === "WARNING" &&
        check.detail.includes("QA_Checks!A2:C2") &&
        check.detail.includes("$2,352,750.03") &&
        check.detail.includes("$2,370,946.29") &&
        check.differenceUsd === 18_196.26,
    ),
  );
  assert.ok(
    body.reconciliation?.qaChecks.some(
      (check) =>
        check.check.startsWith("Prior FY2026") &&
        check.reportedStatus === "PASS" &&
        check.computedStatus === "WARNING" &&
        check.detail.includes("QA_Checks!A3:C3") &&
        check.detail.includes("$2,340,272.16") &&
        check.detail.includes("$2,365,546.14") &&
        check.differenceUsd === 25_273.98,
    ),
  );
  assert.ok(
    body.reconciliation?.scenarioChecks.every(
      (check) =>
        check.reportedStatus === "PASS" && check.computedStatus === "PASS",
    ),
  );
});

test("latest-submission API returns null for an empty database", async () => {
  const response = await fetch(`${apiUrl}/api/variance/workbook/latest`);
  const body = (await response.json()) as {
    submission: UploadResponse | null;
  };
  assert.equal(response.status, 200);
  assert.equal(body.submission, null);
});

test("saved submission reloads sanitized aggregates and honest review status", async () => {
  const uploadResponse = await postWorkbook(referenceWorkbook);
  const uploadBody = await readBody(uploadResponse);
  assert.equal(uploadResponse.status, 200);
  assert.ok(uploadBody.submissionId);

  const response = await fetch(`${apiUrl}/api/variance/workbook/latest`);
  const body = (await response.json()) as {
    submission: UploadResponse | null;
  };
  const saved = body.submission;
  assert.equal(response.status, 200);
  assert.ok(saved);
  assert.equal(saved.submissionId, uploadBody.submissionId);
  assert.equal(saved.comparison, uploadBody.comparison);
  assert.equal(saved.analysis?.total.currentFy2026Usd, 2_370_946.29);
  assert.equal(saved.reviewStatus, "pending_unreviewed");
  assert.equal(saved.comparisonAnalyses?.priorMonthForecast.total.varianceUsd, 5_400.15);
  assert.equal(saved.comparisonAnalyses?.approvedBudget.total.varianceUsd, -32_550.26);
  assert.equal(saved.monthlyTrend?.length, 12);
  assert.equal(saved.analysis?.byProject.length, 0);
  assert.equal(saved.recordLineage?.length, 0);
  assert.ok(
    saved.reconciliation?.farChecks.every(
      (check) =>
        /^FAR check \d+$/.test(check.projectId) &&
        /^FAR asset \d+$/.test(check.assetId),
    ),
  );
  assert.ok(
    saved.analysis?.byBuilding?.every((item) =>
      /^Building group \d+$/.test(item.building),
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(savedRecord?.analysisResult),
    /PRJ005|AS1[-_]ASSET/i,
  );
  assert.deepEqual(savedRecord?.analysisResult.analysis.byProject, []);
  assert.deepEqual(
    savedRecord?.analysisResult.comparisonAnalyses.priorMonthForecast.byProject,
    [],
  );
  assert.equal(savedRecord?.analysisResult.monthlyTrend.length, 12);
  assert.deepEqual(savedRecord?.analysisResult.recordLineage, []);
});

test("requires the source workbook when an older saved row lacks new aggregates", async () => {
  const uploadResponse = await postWorkbook(referenceWorkbook);
  assert.equal(uploadResponse.status, 200);
  assert.ok(savedRecord);
  const legacyPayload = {
    ...savedRecord.analysisResult,
    comparisonAnalyses: undefined,
    monthlyTrend: undefined,
  } as unknown as WorkbookSubmissionRecord["analysisResult"];
  savedRecord = { ...savedRecord, analysisResult: legacyPayload };

  const response = await fetch(`${apiUrl}/api/variance/workbook/latest`);
  const body = await readBody(response);
  assert.equal(response.status, 409);
  assert.equal(body.code, "WORKBOOK_REANALYSIS_REQUIRED");
  assert.match(body.error ?? "", /original workbook is not stored/i);
});

test("persistence read and write failures return safe unavailable responses", async () => {
  failSave = true;
  const uploadResponse = await postWorkbook(referenceWorkbook);
  const uploadBody = await readBody(uploadResponse);
  assert.equal(uploadResponse.status, 503);
  assert.equal(uploadBody.code, "WORKBOOK_PERSISTENCE_UNAVAILABLE");
  assert.match(uploadBody.error ?? "", /could not be saved or loaded/i);
  assert.equal(savedRecord, null);

  failSave = false;
  failRead = true;
  const latestResponse = await fetch(
    `${apiUrl}/api/variance/workbook/latest`,
  );
  const latestBody = await readBody(latestResponse);
  assert.equal(latestResponse.status, 503);
  assert.equal(latestBody.code, "WORKBOOK_PERSISTENCE_UNAVAILABLE");
});

test("reports a hard failure when a Control_Summary dollar control differs", async () => {
  const workbook = await readWorkbook();
  const controlSummary = workbook.getWorksheet("Control_Summary")!;
  controlSummary.getRow(2).getCell(columnNumber(controlSummary, "Current_FY26_USD")).value =
    Number(controlSummary.getRow(2).getCell(columnNumber(controlSummary, "Current_FY26_USD")).value) + 100;

  const response = await postWorkbook(await writeWorkbook(workbook));
  const body = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(body.reconciliation?.status, "FAIL");
  assert.equal(body.reconciliation?.dollarControlStatus, "FAIL");
  assert.equal(body.reconciliation?.farStatus, "PASS");
  assert.ok(
    body.reconciliation?.byBuilding.some((building) => building.status === "FAIL"),
  );
});

test("builds both comparisons and selects the approved-budget view", async () => {
  const response = await postWorkbook(
    referenceWorkbook,
    "Current Forecast vs Approved Budget",
  );
  const body = await readBody(response);

  assert.equal(response.status, 200);
  assert.equal(
    body.analysis?.comparison,
    "Current Forecast vs Approved Budget",
  );
  assert.equal(body.analysis?.total.currentFy2026Usd, 2_370_946.29);
  assert.equal(body.analysis?.total.comparisonFy2026Usd, 2_403_496.55);
  assert.equal(body.analysis?.total.varianceUsd, -32_550.26);
  assert.equal(body.analysis?.total.classification, "Favourable");
  assert.equal(body.analysis?.total.materiality.absoluteFlag, true);
  assert.equal(body.analysis?.total.materiality.relativeFlag, false);
  assert.equal(
    body.comparisonAnalyses?.priorMonthForecast.total.varianceUsd,
    5_400.15,
  );
  assert.equal(
    body.comparisonAnalyses?.approvedBudget.total.varianceUsd,
    -32_550.26,
  );
  assert.equal(
    body.monthlyTrend?.reduce(
      (sum, point) =>
        sum +
        point.byRegion.reduce((monthTotal, group) => monthTotal + group.approvedBudgetUsd, 0),
      0,
    ),
    2_403_496.55,
  );
});

test("merges each partial-capitalization FAR asset into exactly one project", async () => {
  const response = await postWorkbook(referenceWorkbook);
  const body = await readBody(response);
  const workbook = await readWorkbook();
  const projectSchedule = workbook.getWorksheet("AS2_Current")!;
  const assetSchedule = workbook.getWorksheet("AS1_Current")!;
  const projectRow = rowByIdentifier(projectSchedule, "Project_ID", "PRJ005");
  const assetRow = assetSchedule
    .getRows(2, assetSchedule.rowCount - 1)!
    .find(
      (row) =>
        row.getCell(columnNumber(assetSchedule, "Linked_Project_ID")).value ===
          "PRJ005" &&
        typeof row.getCell(
          columnNumber(assetSchedule, "Capitalised_Capex_USD"),
        ).value === "number",
    );
  assert.ok(assetRow);

  const expectedProjectTotal =
    monthlySum(projectSchedule, projectRow) +
    monthlySum(assetSchedule, assetRow);
  const matchingProjectRows =
    body.analysis?.byProject.filter((project) => project.projectId === "PRJ005") ??
    [];
  const matchingLineage =
    body.recordLineage?.filter((record) => record.projectId === "PRJ005") ?? [];
  const assetId = String(
    assetRow.getCell(columnNumber(assetSchedule, "Asset_ID")).value,
  );

  assert.equal(response.status, 200);
  assert.equal(matchingProjectRows.length, 1);
  assert.equal(
    matchingProjectRows[0]?.currentFy2026Usd,
    Number(expectedProjectTotal.toFixed(2)),
  );
  assert.deepEqual(matchingLineage[0]?.sourceRecordIds, ["PRJ005", assetId]);
  assert.ok(
    !body.analysis?.byProject.some(
      (project) => project.projectId === `AS1:${assetId}`,
    ),
  );
  assert.equal(body.reconciliation?.farChecks.length, 4);
  assert.ok(
    body.reconciliation?.farChecks.every(
      (check) => check.computedStatus === "PASS",
    ),
  );
});

test("returns actionable errors for missing sheets and missing months", async () => {
  const missingSheetWorkbook = await readWorkbook();
  const missingBudget = missingSheetWorkbook.getWorksheet("Budget_AS1")!;
  missingSheetWorkbook.removeWorksheet(missingBudget.id);
  const missingSheetResponse = await postWorkbook(
    await writeWorkbook(missingSheetWorkbook),
  );
  const missingSheetBody = await readBody(missingSheetResponse);
  assert.equal(missingSheetResponse.status, 400);
  assert.ok(
    missingSheetBody.issues?.some(
      (issue) =>
        issue.code === "MISSING_SHEET" && issue.sheet === "Budget_AS1",
    ),
  );

  const missingMonthWorkbook = await readWorkbook();
  const currentProject = missingMonthWorkbook.getWorksheet("AS2_Current")!;
  currentProject
    .getRow(2)
    .getCell(columnNumber(currentProject, "Jan")).value = null;
  const missingMonthResponse = await postWorkbook(
    await writeWorkbook(missingMonthWorkbook),
  );
  const missingMonthBody = await readBody(missingMonthResponse);
  assert.equal(missingMonthResponse.status, 400);
  assert.ok(
    missingMonthBody.issues?.some(
      (issue) =>
        issue.sheet === "AS2_Current" &&
        issue.row === 2 &&
        issue.column === "Jan" &&
        issue.code === "MISSING_MONTH_VALUE",
    ),
  );
});

test("zero-fills only explicitly new or cancelled snapshot records", async () => {
  const newProjectWorkbook = await readWorkbook();
  const newProjectChanges = newProjectWorkbook.getWorksheet("Project_Changes")!;
  const categoryColumn = columnNumber(
    newProjectChanges,
    "Analyst_Variance_Category",
  );
  const newProjectChange = newProjectChanges
    .getRows(2, newProjectChanges.rowCount - 1)!
    .find((row) => row.getCell(categoryColumn).value === "New project");
  assert.ok(newProjectChange);
  const newProjectId = String(
    newProjectChange.getCell(columnNumber(newProjectChanges, "Project_ID")).value,
  );
  const newProjectSource = String(
    newProjectChange.getCell(columnNumber(newProjectChanges, "Source")).value,
  );
  const priorNewProjectSheet = newProjectWorkbook.getWorksheet(
    `${newProjectSource}_Prior`,
  )!;
  const priorNewProjectRow = rowByIdentifier(
    priorNewProjectSheet,
    "Project_ID",
    newProjectId,
  );
  priorNewProjectSheet.spliceRows(priorNewProjectRow.number, 1);

  const newProjectResponse = await postWorkbook(
    await writeWorkbook(newProjectWorkbook),
  );
  const newProjectBody = await readBody(newProjectResponse);
  assert.equal(newProjectResponse.status, 200);
  assert.equal(newProjectBody.validation?.sourceRowsPrior, 72);
  assert.equal(
    newProjectBody.analysis?.byProject.find(
      (project) => project.projectId === newProjectId,
    )?.comparisonFy2026Usd,
    0,
  );
  assert.ok(
    !newProjectBody.issues?.some(
      (issue) => issue.code === "UNSUPPORTED_ABSENT_RECORD",
    ),
  );

  const cancelledWorkbook = await readWorkbook();
  const cancelledChanges = cancelledWorkbook.getWorksheet("Project_Changes")!;
  const cancelledChange = cancelledChanges
    .getRows(2, cancelledChanges.rowCount - 1)!
    .find(
      (row) =>
        row.getCell(columnNumber(cancelledChanges, "Analyst_Variance_Category"))
          .value === "Cancelled project",
    );
  assert.ok(cancelledChange);
  const cancelledProjectId = String(
    cancelledChange.getCell(columnNumber(cancelledChanges, "Project_ID")).value,
  );
  const cancelledProjectSource = String(
    cancelledChange.getCell(columnNumber(cancelledChanges, "Source")).value,
  );
  const currentCancelledSheet = cancelledWorkbook.getWorksheet(
    `${cancelledProjectSource}_Current`,
  )!;
  const currentCancelledRow = rowByIdentifier(
    currentCancelledSheet,
    "Project_ID",
    cancelledProjectId,
  );
  const expectedCancelledCurrentTotal = monthlySum(
    currentCancelledSheet,
    currentCancelledRow,
  );
  currentCancelledSheet.spliceRows(currentCancelledRow.number, 1);

  const cancelledResponse = await postWorkbook(
    await writeWorkbook(cancelledWorkbook),
  );
  const cancelledBody = await readBody(cancelledResponse);
  assert.equal(cancelledResponse.status, 200);
  assert.equal(cancelledBody.validation?.sourceRowsCurrent, 76);
  assert.equal(cancelledBody.analysis?.total.currentFy2026Usd, 2_370_946.29);
  assert.equal(
    cancelledBody.analysis?.byProject.find(
      (project) => project.projectId === cancelledProjectId,
    )?.currentFy2026Usd,
    Number(expectedCancelledCurrentTotal.toFixed(2)),
  );
});

test("rejects invalid comparison and unsupported analyst category", async () => {
  const invalidComparison = await postWorkbook(
    referenceWorkbook,
    "Current Forecast vs Latest",
  );
  const comparisonBody = await readBody(invalidComparison);
  assert.equal(invalidComparison.status, 400);
  assert.ok(
    comparisonBody.issues?.some(
      (issue) => issue.code === "INVALID_COMPARISON",
    ),
  );

  const invalidCategoryWorkbook = await readWorkbook();
  const changes = invalidCategoryWorkbook.getWorksheet("Project_Changes")!;
  changes
    .getRow(2)
    .getCell(columnNumber(changes, "Analyst_Variance_Category")).value =
    "AI Reclassified";
  const invalidCategoryResponse = await postWorkbook(
    await writeWorkbook(invalidCategoryWorkbook),
  );
  const invalidCategoryBody = await readBody(invalidCategoryResponse);
  assert.equal(invalidCategoryResponse.status, 400);
  assert.ok(
    invalidCategoryBody.issues?.some(
      (issue) =>
        issue.sheet === "Project_Changes" &&
        issue.row === 2 &&
        issue.column === "Analyst_Variance_Category" &&
        issue.code === "UNSUPPORTED_CATEGORY",
    ),
  );
});

test("rejects malformed numeric cells, duplicate IDs, invalid dates, and uncached formulas", async () => {
  const malformedWorkbook = await readWorkbook();
  const currentAssets = malformedWorkbook.getWorksheet("AS1_Current")!;
  currentAssets.getRow(2).getCell(columnNumber(currentAssets, "Jan")).value =
    "not-a-number";
  const malformedResponse = await postWorkbook(
    await writeWorkbook(malformedWorkbook),
  );
  const malformedBody = await readBody(malformedResponse);
  assert.equal(malformedResponse.status, 400);
  assert.ok(
    malformedBody.issues?.some(
      (issue) =>
        issue.sheet === "AS1_Current" &&
        issue.column === "Jan" &&
        issue.code === "INVALID_NUMBER",
    ),
  );

  const duplicateWorkbook = await readWorkbook();
  const duplicateAssets = duplicateWorkbook.getWorksheet("AS1_Current")!;
  duplicateAssets.getRow(3).getCell(columnNumber(duplicateAssets, "Asset_ID"))
    .value = duplicateAssets
    .getRow(2)
    .getCell(columnNumber(duplicateAssets, "Asset_ID")).value;
  const duplicateResponse = await postWorkbook(
    await writeWorkbook(duplicateWorkbook),
  );
  const duplicateBody = await readBody(duplicateResponse);
  assert.equal(duplicateResponse.status, 400);
  assert.ok(
    duplicateBody.issues?.some((issue) => issue.code === "DUPLICATE_ID"),
  );

  const invalidDateWorkbook = await readWorkbook();
  const currentProjects = invalidDateWorkbook.getWorksheet("AS2_Current")!;
  currentProjects
    .getRow(2)
    .getCell(columnNumber(currentProjects, "Project_Start_Date")).value =
    "2026-02-31";
  const invalidDateResponse = await postWorkbook(
    await writeWorkbook(invalidDateWorkbook),
  );
  const invalidDateBody = await readBody(invalidDateResponse);
  assert.equal(invalidDateResponse.status, 400);
  assert.ok(
    invalidDateBody.issues?.some(
      (issue) =>
        issue.sheet === "AS2_Current" &&
        issue.column === "Project_Start_Date" &&
        issue.code === "INVALID_DATE",
    ),
  );

  const formulaWorkbook = await readWorkbook();
  const formulaAssets = formulaWorkbook.getWorksheet("AS1_Current")!;
  formulaAssets.getRow(2).getCell(columnNumber(formulaAssets, "Jan")).value = {
    formula: "100+100",
  };
  const formulaResponse = await postWorkbook(
    await writeWorkbook(formulaWorkbook),
  );
  const formulaBody = await readBody(formulaResponse);
  assert.equal(formulaResponse.status, 400);
  assert.ok(
    formulaBody.issues?.some(
      (issue) =>
        issue.sheet === "AS1_Current" &&
        issue.column === "Jan" &&
        issue.code === "FORMULA_WITHOUT_VALUE",
    ),
  );
});

test("rejects oversized, unsupported-extension, and invalid-signature files", async () => {
  const oversized = Buffer.alloc(10 * 1024 * 1024 + 1);
  const oversizedResponse = await postWorkbook(oversized);
  const oversizedBody = await readBody(oversizedResponse);
  assert.equal(oversizedResponse.status, 413);
  assert.ok(
    oversizedBody.issues?.some((issue) => issue.code === "FILE_TOO_LARGE"),
  );

  const unsupportedExtension = await postWorkbook(
    referenceWorkbook,
    "Current Forecast vs Prior Month Forecast",
    "VarianceIQ_FY2026.xlsm",
    XLSX_MIME,
  );
  assert.equal(unsupportedExtension.status, 415);

  const unsupportedMime = await postWorkbook(
    referenceWorkbook,
    "Current Forecast vs Prior Month Forecast",
    "VarianceIQ_FY2026.xlsx",
    "application/octet-stream",
  );
  assert.equal(unsupportedMime.status, 415);

  const invalidSignature = await postWorkbook(
    new TextEncoder().encode("not an xlsx file"),
  );
  const invalidSignatureBody = await readBody(invalidSignature);
  assert.equal(invalidSignature.status, 400);
  assert.ok(
    invalidSignatureBody.issues?.some(
      (issue) => issue.code === "INVALID_XLSX_CONTAINER",
    ),
  );

  const unsupportedRequestType = await fetch(
    `${apiUrl}/api/variance/workbook/analyze`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    },
  );
  const unsupportedRequestBody = await readBody(unsupportedRequestType);
  assert.equal(unsupportedRequestType.status, 415);
  assert.ok(
    unsupportedRequestBody.issues?.some(
      (issue) => issue.code === "UNSUPPORTED_CONTENT_TYPE",
    ),
  );
});

