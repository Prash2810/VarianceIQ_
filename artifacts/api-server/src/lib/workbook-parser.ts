import ExcelJS from "exceljs";
import {
  ANALYST_CATEGORIES,
  VARIANCE_COMPARISONS,
  VARIANCE_REGIONS,
  type AnalystCategory,
  type DepreciationProjectComparisonInput,
  type VarianceComparison,
  type VarianceRegion,
} from "./variance-analysis.ts";
import type {
  WorkbookBuildingReconciliation,
  WorkbookCheckStatus,
  WorkbookControlCheck,
  WorkbookFarCheck,
  WorkbookPeriodTotals,
  WorkbookReconciliationStatus,
  WorkbookRecordLineage,
  WorkbookValidationSummary,
} from "@workspace/api-zod";
import { validateXlsxContainer } from "./xlsx-container.ts";

const MONTHS = [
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
] as const;

export type WorkbookMonth = (typeof MONTHS)[number];

export interface WorkbookMonthlyRegionTotal {
  region: VarianceRegion;
  currentForecastUsd: number;
  priorMonthForecastUsd: number;
  approvedBudgetUsd: number;
}

export interface WorkbookMonthlyTrendPoint {
  month: WorkbookMonth;
  byRegion: WorkbookMonthlyRegionTotal[];
}

const REQUIRED_SHEETS = [
  "Start_Here",
  "Building_Master",
  "AS1_Current",
  "AS1_Prior",
  "Budget_AS1",
  "AS2_Current",
  "AS2_Prior",
  "Budget_AS2",
  "AS3_Current",
  "AS3_Prior",
  "Budget_AS3",
  "Project_Changes",
  "Control_Summary",
  "QA_Checks",
  "FAR_Reconciliation",
  "Scenario_QA",
] as const;

const AS1_CURRENT_HEADERS = [
  "Asset_ID",
  "Asset_Class",
  "UEL_Years",
  "Capitalisation_Date",
  "Region",
  "Country",
  "Building",
  "Cost_Centre",
  ...MONTHS,
  "Linked_Project_ID",
  "Capitalised_Capex_USD",
];

const AS1_COMPARISON_HEADERS = [
  "Asset_ID",
  "Linked_Project_ID",
  "Asset_Class",
  "UEL_Years",
  "Capitalisation_Date",
  "Region",
  "Country",
  "Building",
  "Cost_Centre",
  ...MONTHS,
];

const PROJECT_HEADERS = [
  "Project_ID",
  "Project_Name",
  "Project_Status",
  "Project_Start_Date",
  "Expected_Completion_Date",
  "UEL_Prior_Years",
  "UEL_Current_Years",
  "Project_Capex_USD",
  "Region",
  "Country",
  "Building",
  "Cost_Centre",
  ...MONTHS,
];

const BUILDING_HEADERS = [
  "Region",
  "Country",
  "Building",
  "Cost_Centre",
  "Region_Currency",
  "Reporting_Currency",
  "Fiscal_Year",
];

const PROJECT_CHANGE_HEADERS = [
  "Project_ID",
  "Region",
  "Country",
  "Building",
  "Cost_Centre",
  "Source",
  "Analyst_Variance_Category",
  "Change_Description",
  "Prior_Project_Status",
  "Current_Project_Status",
  "Prior_Completion_Date",
  "Current_Completion_Date",
  "UEL_Prior_Years",
  "UEL_Current_Years",
  "Analyst_Review_Status",
];

const CONTROL_HEADERS = [
  "Region",
  "Country",
  "Building",
  "Cost_Centre",
  "Current_FY26_USD",
  "Prior_FY26_USD",
  "Budget_FY26_USD",
  "Current_vs_Prior_USD",
  "Current_vs_Prior_Pct",
  "Current_vs_Budget_USD",
  "Current_vs_Budget_Pct",
];

const QA_HEADERS = ["Validation Check", "Result", "Notes"];

const FAR_HEADERS = [
  "Project_ID",
  "Source",
  "Prior_Project_Capex_USD",
  "Capitalised_to_FAR_USD",
  "Remaining_Project_Capex_USD",
  "Prior_UEL_Years",
  "Current_UEL_Years",
  "FAR_Dep_Nov_USD",
  "Project_Dep_Nov_USD",
  "Expected_Total_Nov_USD",
  "Nov_Check",
  "FAR_Dep_Dec_USD",
  "Project_Dep_Dec_USD",
  "Expected_Total_Dec_USD",
  "Dec_Check",
  "Capex_Check",
];

const SCENARIO_HEADERS = [
  "Scenario",
  "Test_Project_IDs",
  "Control Objective",
  "Observed Result",
  "Status",
];

const CATEGORY_LABELS: Record<string, AnalystCategory> = {
  "New project": "New Project",
  "Cancelled project": "Cancelled Project",
  "Timing difference": "Timing Difference",
  "Scope increase/decrease": "Scope Increase/Decrease",
  FAR: "FAR",
  Others: "Others",
};

const MAX_ISSUES = 500;
const CENTS_TOLERANCE = 1;

export interface ParsedWorkbookAnalysis {
  projects: DepreciationProjectComparisonInput[];
  projectsByComparison: Record<
    VarianceComparison,
    DepreciationProjectComparisonInput[]
  >;
  monthlyTrend: WorkbookMonthlyTrendPoint[];
  validation: WorkbookValidationSummary;
  reconciliation: {
    status: WorkbookReconciliationStatus;
    dollarControlStatus: "PASS" | "FAIL";
    farStatus: "PASS" | "FAIL";
    percentageStatus: "UNVERIFIED";
    percentageDetail: string;
    sourceTotals: WorkbookPeriodTotals;
    controlTotals: WorkbookPeriodTotals;
    differences: WorkbookPeriodTotals;
    byBuilding: WorkbookBuildingReconciliation[];
    qaChecks: WorkbookControlCheck[];
    scenarioChecks: WorkbookControlCheck[];
    farChecks: WorkbookFarCheck[];
  };
  recordLineage: WorkbookRecordLineage[];
}

export type WorkbookIssue = {
  sheet: string;
  row: number | null;
  column: string | null;
  code: string;
  message: string;
};

export class WorkbookValidationError extends Error {
  constructor(public readonly issues: WorkbookIssue[]) {
    super("Workbook validation failed.");
    this.name = "WorkbookValidationError";
  }
}

type Period = "current" | "prior" | "budget";
type Schedule = "AS1" | "AS2" | "AS3";
type CategorySource = "Project_Changes" | "AS1_FAR_source_schedule";

type Location = {
  region: VarianceRegion;
  country: string;
  building: string;
  costCentre: string;
};

type SourceRecord = Location & {
  period: Period;
  schedule: Schedule;
  recordId: string;
  key: string;
  name: string;
  linkedProjectId: string | null;
  category: AnalystCategory | null;
  categorySource: CategorySource | null;
  monthsCents: number[];
  row: number;
  status: string | null;
  startDate: string | null;
  completionDate: string | null;
  capexCents: number | null;
  assetClass: string | null;
  uelCents: number | null;
  uelPriorCents: number | null;
  capitalisationDate: string | null;
};

type ProjectChange = Location & {
  projectId: string;
  source: "AS2" | "AS3";
  category: AnalystCategory;
  priorStatus: string;
  currentStatus: string;
  priorCompletionDate: string;
  currentCompletionDate: string;
  reviewStatus: string;
  description: string;
  uelPriorCents: number;
  uelCurrentCents: number;
  row: number;
};

type BuildingMaster = Location & {
  regionCurrency: string;
  reportingCurrency: string;
  fiscalYear: number;
  row: number;
};

type ControlRecord = Location & {
  currentCents: number;
  priorCents: number;
  budgetCents: number;
  currentVsPriorCents: number;
  currentVsBudgetCents: number;
  row: number;
};

type QaRecord = { check: string; result: string; notes: string; row: number };
type ScenarioRecord = {
  scenario: string;
  testProjectIds: string;
  objective: string;
  observed: string;
  status: string;
  row: number;
};

type FarRecord = {
  projectId: string;
  source: "AS2" | "AS3";
  priorProjectCapexCents: number;
  capitalisedCapexCents: number;
  remainingProjectCapexCents: number;
  priorUelCents: number;
  currentUelCents: number;
  farNovCents: number;
  projectNovCents: number;
  expectedNovCents: number;
  novStatus: string;
  farDecCents: number;
  projectDecCents: number;
  expectedDecCents: number;
  decStatus: string;
  capexStatus: string;
  row: number;
};

type SheetRow = { rowNumber: number; row: ExcelJS.Row };
type ParsedSheet = {
  worksheet: ExcelJS.Worksheet;
  headers: Map<string, number>;
  rows: SheetRow[];
};

type PreparedRecord = {
  id: string;
  name: string;
  region: VarianceRegion;
  building: string;
  category: AnalystCategory;
  categorySource: CategorySource;
  sourceSchedules: Schedule[];
  sourceRecordIds: string[];
  linkedProjectIds: string[];
  monthsByPeriod: Record<Period, number[]>;
  locationKey: string;
};

type FarLink = {
  far: FarRecord;
  asset: SourceRecord;
};

const addIssue = (
  issues: WorkbookIssue[],
  issue: WorkbookIssue,
): void => {
  if (issues.length < MAX_ISSUES) {
    issues.push(issue);
  } else if (issues.length === MAX_ISSUES) {
    issues.push({
      sheet: "Workbook",
      row: null,
      column: null,
      code: "TOO_MANY_ISSUES",
      message: "Additional validation issues were omitted; correct the listed issues and retry.",
    });
  }
};

const cellLocation = (
  sheet: string,
  row: number | null,
  column: string | null,
  code: string,
  message: string,
): WorkbookIssue => ({ sheet, row, column, code, message });

function readResolvedCell(
  cell: ExcelJS.Cell,
  sheet: string,
  row: number,
  column: string,
  issues: WorkbookIssue[],
): unknown {
  const value: unknown = cell.value;
  if (
    cell.type === ExcelJS.ValueType.Error ||
    (typeof value === "object" &&
      value !== null &&
      "error" in value)
  ) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        row,
        column,
        "ERROR_CELL",
        "Excel error cells cannot be analyzed.",
      ),
    );
    return null;
  }

  if (cell.type === ExcelJS.ValueType.Formula) {
    if (
      typeof value !== "object" ||
      value === null ||
      !("result" in value) ||
      value.result === null ||
      value.result === undefined
    ) {
      addIssue(
        issues,
        cellLocation(
          sheet,
          row,
          column,
          "FORMULA_WITHOUT_VALUE",
          "Formula cells must contain a cached value; formulas are not recalculated.",
        ),
      );
      return null;
    }
    if (
      typeof value.result === "object" &&
      value.result !== null &&
      "error" in value.result
    ) {
      addIssue(
        issues,
        cellLocation(
          sheet,
          row,
          column,
          "ERROR_CELL",
          "Excel formula error cells cannot be analyzed.",
        ),
      );
      return null;
    }
    return value.result;
  }

  if (
    typeof value === "object" &&
    value !== null &&
    "richText" in value &&
    Array.isArray(value.richText)
  ) {
    return value.richText
      .map((part: { text?: unknown }) =>
        typeof part.text === "string" ? part.text : "",
      )
      .join("");
  }

  return value;
}

function readText(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  header: string,
  issues: WorkbookIssue[],
  options: { required?: boolean } = {},
): string | null {
  const columnNumber = headers.get(header);
  if (!columnNumber) return null;
  const value = readResolvedCell(
    row.getCell(columnNumber),
    sheet,
    rowNumber,
    header,
    issues,
  );
  if (value === null || value === undefined || value === "") {
    if (options.required !== false) {
      addIssue(
        issues,
        cellLocation(
          sheet,
          rowNumber,
          header,
          "MISSING_VALUE",
          "This required value is blank.",
        ),
      );
    }
    return null;
  }
  if (typeof value !== "string") {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_TEXT",
        "This value must be text.",
      ),
    );
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 && options.required !== false) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "MISSING_VALUE",
        "This required value is blank.",
      ),
    );
    return null;
  }
  return trimmed || null;
}

function readCents(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  header: string,
  issues: WorkbookIssue[],
  options: { required?: boolean } = {},
): number | null {
  const columnNumber = headers.get(header);
  if (!columnNumber) return null;
  const value = readResolvedCell(
    row.getCell(columnNumber),
    sheet,
    rowNumber,
    header,
    issues,
  );
  if (value === null || value === undefined || value === "") {
    if (options.required !== false) {
      addIssue(
        issues,
        cellLocation(
          sheet,
          rowNumber,
          header,
          "MISSING_MONTH_VALUE",
          "Enter a numeric value for this month; blank cells are not treated as zero.",
        ),
      );
    }
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_NUMBER",
        "This financial value must be a finite numeric cell.",
      ),
    );
    return null;
  }
  const cents = Math.round(value * 100);
  if (
    !Number.isSafeInteger(cents) ||
    Math.abs(value * 100 - cents) > 0.00001
  ) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_CURRENCY_PRECISION",
        "USD values must be finite and have no more than two decimal places.",
      ),
    );
    return null;
  }
  return cents;
}

function readFiniteNumber(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  header: string,
  issues: WorkbookIssue[],
): number | null {
  const columnNumber = headers.get(header);
  if (!columnNumber) return null;
  const value = readResolvedCell(
    row.getCell(columnNumber),
    sheet,
    rowNumber,
    header,
    issues,
  );
  if (value === null || value === undefined || value === "") {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "MISSING_VALUE",
        "This required control value is blank.",
      ),
    );
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_NUMBER",
        "This control value must be a finite numeric cell.",
      ),
    );
    return null;
  }
  return value;
}

function readOptionalCents(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  header: string,
  issues: WorkbookIssue[],
): number | null {
  return readCents(sheet, rowNumber, headers, row, header, issues, {
    required: false,
  });
}

function readDate(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  header: string,
  issues: WorkbookIssue[],
): string | null {
  const columnNumber = headers.get(header);
  if (!columnNumber) return null;
  const value = readResolvedCell(
    row.getCell(columnNumber),
    sheet,
    rowNumber,
    header,
    issues,
  );
  if (value === null || value === undefined || value === "") {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "MISSING_DATE",
        "This required date is blank.",
      ),
    );
    return null;
  }

  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value !== "string") {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_DATE",
        "Use a valid Excel date or ISO date value (YYYY-MM-DD).",
      ),
    );
    return null;
  }

  const match = value.trim().match(
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z?)?$/,
  );
  if (!match) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_DATE",
        "Use a valid ISO date value (YYYY-MM-DD).",
      ),
    );
    return null;
  }
  const [, year, month, day, hour = "00", minute = "00", second = "00"] =
    match;
  const candidate = new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
    ),
  );
  if (
    candidate.getUTCFullYear() !== Number(year) ||
    candidate.getUTCMonth() + 1 !== Number(month) ||
    candidate.getUTCDate() !== Number(day) ||
    Number(hour) > 23 ||
    Number(minute) > 59 ||
    Number(second) > 59
  ) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        header,
        "INVALID_DATE",
        "This date is not a valid calendar date.",
      ),
    );
    return null;
  }
  return `${year}-${month}-${day}`;
}

function parseSheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  expectedHeaders: readonly string[],
  issues: WorkbookIssue[],
): ParsedSheet | null {
  const worksheet = workbook.getWorksheet(sheetName);
  if (!worksheet) {
    addIssue(
      issues,
      cellLocation(
        sheetName,
        null,
        null,
        "MISSING_SHEET",
        `Required worksheet "${sheetName}" is missing.`,
      ),
    );
    return null;
  }

  const headerRow = worksheet.getRow(1);
  const headers = new Map<string, number>();
  headerRow.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
    const value = readResolvedCell(
      cell,
      sheetName,
      1,
      String(columnNumber),
      issues,
    );
    if (typeof value !== "string" || value.trim().length === 0) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          1,
          String(columnNumber),
          "INVALID_HEADER",
          "Column headers must be non-empty text.",
        ),
      );
      return;
    }
    const header = value.trim();
    if (headers.has(header)) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          1,
          header,
          "DUPLICATE_HEADER",
          "Column headers must be unique.",
        ),
      );
      return;
    }
    headers.set(header, columnNumber);
  });

  for (const header of expectedHeaders) {
    if (!headers.has(header)) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          1,
          header,
          "MISSING_HEADER",
          `Required column "${header}" is missing.`,
        ),
      );
    }
  }
  for (const header of headers.keys()) {
    if (!expectedHeaders.includes(header)) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          1,
          header,
          "UNSUPPORTED_HEADER",
          `Column "${header}" is not part of the supported v3 workbook format.`,
        ),
      );
    }
  }

  const rows: SheetRow[] = [];
  for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    let hasValue = false;
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (cell.value !== null && cell.value !== undefined) hasValue = true;
    });
    if (hasValue) rows.push({ rowNumber, row });
  }
  return { worksheet, headers, rows };
}

function readRegion(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  issues: WorkbookIssue[],
): VarianceRegion | null {
  const value = readText(sheet, rowNumber, headers, row, "Region", issues);
  if (!value) return null;
  if (!VARIANCE_REGIONS.includes(value as VarianceRegion)) {
    addIssue(
      issues,
      cellLocation(
        sheet,
        rowNumber,
        "Region",
        "UNSUPPORTED_REGION",
        'Region must be exactly "Americas", "EMEA", or "APAC".',
      ),
    );
    return null;
  }
  return value as VarianceRegion;
}

function readLocation(
  sheet: string,
  rowNumber: number,
  headers: Map<string, number>,
  row: ExcelJS.Row,
  issues: WorkbookIssue[],
): Location | null {
  const region = readRegion(sheet, rowNumber, headers, row, issues);
  const country = readText(sheet, rowNumber, headers, row, "Country", issues);
  const building = readText(sheet, rowNumber, headers, row, "Building", issues);
  const costCentre = readText(
    sheet,
    rowNumber,
    headers,
    row,
    "Cost_Centre",
    issues,
  );
  if (!region || !country || !building || !costCentre) return null;
  return { region, country, building, costCentre };
}

function parseBuildingMaster(
  sheet: ParsedSheet | null,
  issues: WorkbookIssue[],
): BuildingMaster[] {
  if (!sheet) return [];
  const records: BuildingMaster[] = [];
  const keys = new Set<string>();
  for (const { rowNumber, row } of sheet.rows) {
    const location = readLocation(
      "Building_Master",
      rowNumber,
      sheet.headers,
      row,
      issues,
    );
    const regionCurrency = readText(
      "Building_Master",
      rowNumber,
      sheet.headers,
      row,
      "Region_Currency",
      issues,
    );
    const reportingCurrency = readText(
      "Building_Master",
      rowNumber,
      sheet.headers,
      row,
      "Reporting_Currency",
      issues,
    );
    const fiscalYear = readCents(
      "Building_Master",
      rowNumber,
      sheet.headers,
      row,
      "Fiscal_Year",
      issues,
    );
    if (
      !location ||
      !regionCurrency ||
      !reportingCurrency ||
      fiscalYear === null
    ) {
      continue;
    }
    const key = locationKey(
      location.region,
      location.building,
      location.costCentre,
    );
    if (keys.has(key)) {
      addIssue(
        issues,
        cellLocation(
          "Building_Master",
          rowNumber,
          "Building",
          "DUPLICATE_BUILDING",
          "Each region, building, and cost-centre combination must be unique.",
        ),
      );
      continue;
    }
    keys.add(key);
    if (reportingCurrency !== "USD" || regionCurrency !== "USD") {
      addIssue(
        issues,
        cellLocation(
          "Building_Master",
          rowNumber,
          "Reporting_Currency",
          "UNSUPPORTED_CURRENCY",
          "The supported workbook reports in USD without currency conversion.",
        ),
      );
    }
    if (fiscalYear !== 202_600) {
      addIssue(
        issues,
        cellLocation(
          "Building_Master",
          rowNumber,
          "Fiscal_Year",
          "UNSUPPORTED_FISCAL_YEAR",
          "Only FY2026 workbooks are supported.",
        ),
      );
    }
    records.push({
      ...location,
      regionCurrency,
      reportingCurrency,
      fiscalYear: fiscalYear / 100,
      row: rowNumber,
    });
  }
  if (records.length === 0) {
    addIssue(
      issues,
      cellLocation(
        "Building_Master",
        2,
        null,
        "EMPTY_BUILDING_MASTER",
        "Building_Master must contain at least one building.",
      ),
    );
  }
  return records;
}

function parseProjectChanges(
  sheet: ParsedSheet | null,
  issues: WorkbookIssue[],
): ProjectChange[] {
  if (!sheet) return [];
  const records: ProjectChange[] = [];
  const seen = new Map<string, number>();
  for (const { rowNumber, row } of sheet.rows) {
    const projectId = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Project_ID",
      issues,
    );
    const location = readLocation(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      issues,
    );
    const source = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Source",
      issues,
    );
    const rawCategory = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Analyst_Variance_Category",
      issues,
    );
    const description = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Change_Description",
      issues,
    );
    const priorStatus = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Prior_Project_Status",
      issues,
    );
    const currentStatus = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Current_Project_Status",
      issues,
    );
    const priorCompletionDate = readDate(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Prior_Completion_Date",
      issues,
    );
    const currentCompletionDate = readDate(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Current_Completion_Date",
      issues,
    );
    const uelPriorCents = readCents(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "UEL_Prior_Years",
      issues,
    );
    const uelCurrentCents = readCents(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "UEL_Current_Years",
      issues,
    );
    const reviewStatus = readText(
      "Project_Changes",
      rowNumber,
      sheet.headers,
      row,
      "Analyst_Review_Status",
      issues,
    );
    if (projectId && seen.has(projectId)) {
      addIssue(
        issues,
        cellLocation(
          "Project_Changes",
          rowNumber,
          "Project_ID",
          "DUPLICATE_ID",
          `Project_ID duplicates row ${seen.get(projectId)}.`,
        ),
      );
    } else if (projectId) {
      seen.set(projectId, rowNumber);
    }

    if (rawCategory && !Object.hasOwn(CATEGORY_LABELS, rawCategory)) {
      addIssue(
        issues,
        cellLocation(
          "Project_Changes",
          rowNumber,
          "Analyst_Variance_Category",
          "UNSUPPORTED_CATEGORY",
          "Use one of the six supported workbook labels: New project, Cancelled project, Timing difference, Scope increase/decrease, FAR, or Others.",
        ),
      );
    }
    const category = rawCategory ? CATEGORY_LABELS[rawCategory] : undefined;
    if (source !== "AS2" && source !== "AS3") {
      addIssue(
        issues,
        cellLocation(
          "Project_Changes",
          rowNumber,
          "Source",
          "UNSUPPORTED_SOURCE",
          'Project_Changes Source must be exactly "AS2" or "AS3".',
        ),
      );
    }
    if (
      !projectId ||
      !location ||
      !category ||
      (source !== "AS2" && source !== "AS3") ||
      !description ||
      !priorStatus ||
      !currentStatus ||
      !priorCompletionDate ||
      !currentCompletionDate ||
      uelPriorCents === null ||
      uelCurrentCents === null ||
      !reviewStatus
    ) {
      continue;
    }
    records.push({
      ...location,
      projectId,
      source,
      category,
      priorStatus,
      currentStatus,
      priorCompletionDate,
      currentCompletionDate,
      reviewStatus,
      description,
      uelPriorCents,
      uelCurrentCents,
      row: rowNumber,
    });
  }
  return records;
}

function parseAssetSheet(
  sheet: ParsedSheet | null,
  period: Period,
  issues: WorkbookIssue[],
): SourceRecord[] {
  if (!sheet) return [];
  const sheetName = sheet.worksheet.name;
  const records: SourceRecord[] = [];
  const seen = new Map<string, number>();
  for (const { rowNumber, row } of sheet.rows) {
    const assetId = readText(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Asset_ID",
      issues,
    );
    const assetClass = readText(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Asset_Class",
      issues,
    );
    const uelCents = readCents(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "UEL_Years",
      issues,
    );
    const capitalisationDate = readDate(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Capitalisation_Date",
      issues,
    );
    const location = readLocation(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      issues,
    );
    const linkedProjectId = readText(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Linked_Project_ID",
      issues,
      { required: false },
    );
    const capexCents =
      period === "current"
        ? readOptionalCents(
            sheetName,
            rowNumber,
            sheet.headers,
            row,
            "Capitalised_Capex_USD",
            issues,
          )
        : null;
    const monthsCents = MONTHS.map((month) =>
      readCents(
        sheetName,
        rowNumber,
        sheet.headers,
        row,
        month,
        issues,
      ),
    );
    if (assetId && seen.has(assetId)) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          rowNumber,
          "Asset_ID",
          "DUPLICATE_ID",
          `Asset_ID duplicates row ${seen.get(assetId)}.`,
        ),
      );
    } else if (assetId) {
      seen.set(assetId, rowNumber);
    }
    if (
      !assetId ||
      !assetClass ||
      uelCents === null ||
      !capitalisationDate ||
      !location ||
      monthsCents.some((value) => value === null)
    ) {
      continue;
    }
    records.push({
      period,
      schedule: "AS1",
      recordId: assetId,
      key: `AS1:${assetId}`,
      name: `${assetClass} asset ${assetId}`,
      ...location,
      linkedProjectId,
      category: null,
      categorySource: null,
      monthsCents: monthsCents as number[],
      row: rowNumber,
      status: null,
      startDate: null,
      completionDate: null,
      capexCents,
      assetClass,
      uelCents,
      uelPriorCents: null,
      capitalisationDate,
    });
  }
  return records;
}

function parseProjectSheet(
  sheet: ParsedSheet | null,
  period: Period,
  schedule: "AS2" | "AS3",
  issues: WorkbookIssue[],
): SourceRecord[] {
  if (!sheet) return [];
  const sheetName = sheet.worksheet.name;
  const records: SourceRecord[] = [];
  const seen = new Map<string, number>();
  for (const { rowNumber, row } of sheet.rows) {
    const projectId = readText(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Project_ID",
      issues,
    );
    const name = readText(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Project_Name",
      issues,
    );
    const status = readText(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Project_Status",
      issues,
    );
    const startDate = readDate(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Project_Start_Date",
      issues,
    );
    const completionDate = readDate(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Expected_Completion_Date",
      issues,
    );
    const uelPriorCents = readCents(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "UEL_Prior_Years",
      issues,
    );
    const uelCents = readCents(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "UEL_Current_Years",
      issues,
    );
    const capexCents = readCents(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      "Project_Capex_USD",
      issues,
    );
    const location = readLocation(
      sheetName,
      rowNumber,
      sheet.headers,
      row,
      issues,
    );
    const monthsCents = MONTHS.map((month) =>
      readCents(
        sheetName,
        rowNumber,
        sheet.headers,
        row,
        month,
        issues,
      ),
    );
    if (projectId && seen.has(projectId)) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          rowNumber,
          "Project_ID",
          "DUPLICATE_ID",
          `Project_ID duplicates row ${seen.get(projectId)}.`,
        ),
      );
    } else if (projectId) {
      seen.set(projectId, rowNumber);
    }
    if (
      !projectId ||
      !name ||
      !status ||
      !startDate ||
      !completionDate ||
      uelPriorCents === null ||
      uelCents === null ||
      capexCents === null ||
      !location ||
      monthsCents.some((value) => value === null)
    ) {
      continue;
    }
    records.push({
      period,
      schedule,
      recordId: projectId,
      key: projectId,
      name,
      ...location,
      linkedProjectId: null,
      category: null,
      categorySource: null,
      monthsCents: monthsCents as number[],
      row: rowNumber,
      status,
      startDate,
      completionDate,
      capexCents,
      assetClass: null,
      uelCents,
      uelPriorCents,
      capitalisationDate: null,
    });
  }
  return records;
}

function parseControlSummary(
  sheet: ParsedSheet | null,
  issues: WorkbookIssue[],
): ControlRecord[] {
  if (!sheet) return [];
  const records: ControlRecord[] = [];
  const seen = new Set<string>();
  for (const { rowNumber, row } of sheet.rows) {
    const location = readLocation(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      issues,
    );
    const currentCents = readCents(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Current_FY26_USD",
      issues,
    );
    const priorCents = readCents(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Prior_FY26_USD",
      issues,
    );
    const budgetCents = readCents(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Budget_FY26_USD",
      issues,
    );
    const currentVsPriorCents = readCents(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Current_vs_Prior_USD",
      issues,
    );
    const currentVsPriorPct = readFiniteNumber(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Current_vs_Prior_Pct",
      issues,
    );
    const currentVsBudgetCents = readCents(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Current_vs_Budget_USD",
      issues,
    );
    const currentVsBudgetPct = readFiniteNumber(
      "Control_Summary",
      rowNumber,
      sheet.headers,
      row,
      "Current_vs_Budget_Pct",
      issues,
    );
    if (
      !location ||
      currentCents === null ||
      priorCents === null ||
      budgetCents === null ||
      currentVsPriorCents === null ||
      currentVsBudgetCents === null ||
      currentVsPriorPct === null ||
      currentVsBudgetPct === null
    ) {
      continue;
    }
    const key = locationKey(
      location.region,
      location.building,
      location.costCentre,
    );
    if (seen.has(key)) {
      addIssue(
        issues,
        cellLocation(
          "Control_Summary",
          rowNumber,
          "Building",
          "DUPLICATE_CONTROL_ROW",
          "Each building must have one Control_Summary row.",
        ),
      );
      continue;
    }
    seen.add(key);
    records.push({
      ...location,
      currentCents,
      priorCents,
      budgetCents,
      currentVsPriorCents,
      currentVsBudgetCents,
      row: rowNumber,
    });
  }
  return records;
}

function parseQaChecks(
  sheet: ParsedSheet | null,
  issues: WorkbookIssue[],
): QaRecord[] {
  if (!sheet) return [];
  const records: QaRecord[] = [];
  for (const { rowNumber, row } of sheet.rows) {
    const check = readText(
      "QA_Checks",
      rowNumber,
      sheet.headers,
      row,
      "Validation Check",
      issues,
    );
    const result = readText(
      "QA_Checks",
      rowNumber,
      sheet.headers,
      row,
      "Result",
      issues,
    );
    const notes = readText(
      "QA_Checks",
      rowNumber,
      sheet.headers,
      row,
      "Notes",
      issues,
    );
    if (check && result && notes) {
      records.push({ check, result, notes, row: rowNumber });
    }
  }
  return records;
}

function parseScenarioChecks(
  sheet: ParsedSheet | null,
  issues: WorkbookIssue[],
): ScenarioRecord[] {
  if (!sheet) return [];
  const records: ScenarioRecord[] = [];
  for (const { rowNumber, row } of sheet.rows) {
    const scenario = readText(
      "Scenario_QA",
      rowNumber,
      sheet.headers,
      row,
      "Scenario",
      issues,
    );
    const testProjectIds = readText(
      "Scenario_QA",
      rowNumber,
      sheet.headers,
      row,
      "Test_Project_IDs",
      issues,
    );
    const objective = readText(
      "Scenario_QA",
      rowNumber,
      sheet.headers,
      row,
      "Control Objective",
      issues,
    );
    const observed = readText(
      "Scenario_QA",
      rowNumber,
      sheet.headers,
      row,
      "Observed Result",
      issues,
    );
    const status = readText(
      "Scenario_QA",
      rowNumber,
      sheet.headers,
      row,
      "Status",
      issues,
    );
    if (scenario && testProjectIds && objective && observed && status) {
      records.push({
        scenario,
        testProjectIds,
        objective,
        observed,
        status,
        row: rowNumber,
      });
    }
  }
  return records;
}

function parseFarReconciliation(
  sheet: ParsedSheet | null,
  issues: WorkbookIssue[],
): FarRecord[] {
  if (!sheet) return [];
  const records: FarRecord[] = [];
  const seen = new Map<string, number>();
  for (const { rowNumber, row } of sheet.rows) {
    const projectId = readText(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Project_ID",
      issues,
    );
    const source = readText(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Source",
      issues,
    );
    const priorProjectCapexCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Prior_Project_Capex_USD",
      issues,
    );
    const capitalisedCapexCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Capitalised_to_FAR_USD",
      issues,
    );
    const remainingProjectCapexCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Remaining_Project_Capex_USD",
      issues,
    );
    const priorUelCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Prior_UEL_Years",
      issues,
    );
    const currentUelCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Current_UEL_Years",
      issues,
    );
    const farNovCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "FAR_Dep_Nov_USD",
      issues,
    );
    const projectNovCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Project_Dep_Nov_USD",
      issues,
    );
    const expectedNovCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Expected_Total_Nov_USD",
      issues,
    );
    const novStatus = readText(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Nov_Check",
      issues,
    );
    const farDecCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "FAR_Dep_Dec_USD",
      issues,
    );
    const projectDecCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Project_Dep_Dec_USD",
      issues,
    );
    const expectedDecCents = readCents(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Expected_Total_Dec_USD",
      issues,
    );
    const decStatus = readText(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Dec_Check",
      issues,
    );
    const capexStatus = readText(
      "FAR_Reconciliation",
      rowNumber,
      sheet.headers,
      row,
      "Capex_Check",
      issues,
    );

    if (projectId && seen.has(projectId)) {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          rowNumber,
          "Project_ID",
          "DUPLICATE_FAR_LINK",
          `Project_ID duplicates row ${seen.get(projectId)}.`,
        ),
      );
    } else if (projectId) {
      seen.set(projectId, rowNumber);
    }
    if (source !== "AS2" && source !== "AS3") {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          rowNumber,
          "Source",
          "UNSUPPORTED_SOURCE",
          'FAR_Reconciliation Source must be exactly "AS2" or "AS3".',
        ),
      );
    }
    if (
      !projectId ||
      (source !== "AS2" && source !== "AS3") ||
      priorProjectCapexCents === null ||
      capitalisedCapexCents === null ||
      remainingProjectCapexCents === null ||
      priorUelCents === null ||
      currentUelCents === null ||
      farNovCents === null ||
      projectNovCents === null ||
      expectedNovCents === null ||
      !novStatus ||
      farDecCents === null ||
      projectDecCents === null ||
      expectedDecCents === null ||
      !decStatus ||
      !capexStatus
    ) {
      continue;
    }
    records.push({
      projectId,
      source,
      priorProjectCapexCents,
      capitalisedCapexCents,
      remainingProjectCapexCents,
      priorUelCents,
      currentUelCents,
      farNovCents,
      projectNovCents,
      expectedNovCents,
      novStatus,
      farDecCents,
      projectDecCents,
      expectedDecCents,
      decStatus,
      capexStatus,
      row: rowNumber,
    });
  }
  return records;
}

function locationKey(
  region: string,
  building: string,
  costCentre: string,
): string {
  return `${region}\u0000${building}\u0000${costCentre}`;
}

function isLocationInMaster(
  record: Location,
  master: BuildingMaster[],
): boolean {
  return master.some(
    (building) =>
      building.region === record.region &&
      building.building === record.building &&
      building.costCentre === record.costCentre &&
      building.country === record.country,
  );
}

function sumCents(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function toUsd(cents: number): number {
  return cents / 100;
}

function equalCents(left: number, right: number): boolean {
  return Math.abs(left - right) <= CENTS_TOLERANCE;
}

function allMonthsZero(months: readonly number[]): boolean {
  return months.every((amount) => amount === 0);
}

function yearActuals(months: readonly number[]): number[] {
  return months.slice(0, 10);
}

function yearForecast(months: readonly number[]): number[] {
  return months.slice(10, 12);
}

function emptyMonths(): number[] {
  return Array.from({ length: 12 }, () => 0);
}

export async function parseVarianceWorkbook(
  buffer: Buffer,
  comparison: VarianceComparison,
): Promise<ParsedWorkbookAnalysis> {
  const issues: WorkbookIssue[] = [];
  try {
    await validateXlsxContainer(buffer);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "The uploaded file is not a supported .xlsx workbook.";
    addIssue(
      issues,
      cellLocation("File", null, null, "INVALID_XLSX_CONTAINER", message),
    );
    throw new WorkbookValidationError(issues);
  }

  const workbook = new ExcelJS.Workbook();
  try {
    // ExcelJS 4.x does not reconcile absolute table relationships emitted by
    // the v3 template. Table formatting is not financial data, so skip only
    // those tableParts and read the original worksheet cells by header.
    const excelBuffer = Buffer.from(buffer) as unknown as Parameters<
      typeof workbook.xlsx.load
    >[0];
    await workbook.xlsx.load(excelBuffer, {
      ignoreNodes: ["tableParts"],
    });
  } catch {
    addIssue(
      issues,
      cellLocation(
        "File",
        null,
        null,
        "INVALID_XLSX_CONTENT",
        "The workbook could not be read. Confirm it is an uncorrupted VarianceIQ v3 .xlsx file.",
      ),
    );
    throw new WorkbookValidationError(issues);
  }

  const allowedSheets = new Set<string>(REQUIRED_SHEETS);
  for (const worksheet of workbook.worksheets) {
    if (!allowedSheets.has(worksheet.name)) {
      addIssue(
        issues,
        cellLocation(
          worksheet.name,
          null,
          null,
          "UNSUPPORTED_SHEET",
          `Worksheet "${worksheet.name}" is not part of the supported v3 workbook.`,
        ),
      );
    }
  }
  for (const sheetName of REQUIRED_SHEETS) {
    if (!workbook.getWorksheet(sheetName)) {
      addIssue(
        issues,
        cellLocation(
          sheetName,
          null,
          null,
          "MISSING_SHEET",
          `Required worksheet "${sheetName}" is missing.`,
        ),
      );
    }
  }
  if (issues.length > 0) throw new WorkbookValidationError(issues);

  const title = readResolvedCell(
    workbook.getWorksheet("Start_Here")!.getCell("A1"),
    "Start_Here",
    1,
    "A",
    issues,
  );
  if (title !== "VarianceIQ — FY2026 Synthetic Depreciation Dataset") {
    addIssue(
      issues,
      cellLocation(
        "Start_Here",
        1,
        "A",
        "UNSUPPORTED_TEMPLATE",
        "Use the supported VarianceIQ FY2026 synthetic v3 workbook template.",
      ),
    );
  }

  const parsedSheets = new Map<string, ParsedSheet | null>();
  const expectedHeaders: Record<string, readonly string[]> = {
    Building_Master: BUILDING_HEADERS,
    AS1_Current: AS1_CURRENT_HEADERS,
    AS1_Prior: AS1_COMPARISON_HEADERS,
    Budget_AS1: AS1_COMPARISON_HEADERS,
    AS2_Current: PROJECT_HEADERS,
    AS2_Prior: PROJECT_HEADERS,
    Budget_AS2: PROJECT_HEADERS,
    AS3_Current: PROJECT_HEADERS,
    AS3_Prior: PROJECT_HEADERS,
    Budget_AS3: PROJECT_HEADERS,
    Project_Changes: PROJECT_CHANGE_HEADERS,
    Control_Summary: CONTROL_HEADERS,
    QA_Checks: QA_HEADERS,
    FAR_Reconciliation: FAR_HEADERS,
    Scenario_QA: SCENARIO_HEADERS,
  };
  for (const [sheetName, headers] of Object.entries(expectedHeaders)) {
    parsedSheets.set(
      sheetName,
      parseSheet(workbook, sheetName, headers, issues),
    );
  }

  const buildings = parseBuildingMaster(
    parsedSheets.get("Building_Master") ?? null,
    issues,
  );
  const projectChanges = parseProjectChanges(
    parsedSheets.get("Project_Changes") ?? null,
    issues,
  );
  const changesById = new Map(
    projectChanges.map((change) => [change.projectId, change]),
  );
  const controls = parseControlSummary(
    parsedSheets.get("Control_Summary") ?? null,
    issues,
  );
  const qaRows = parseQaChecks(
    parsedSheets.get("QA_Checks") ?? null,
    issues,
  );
  const scenarioRows = parseScenarioChecks(
    parsedSheets.get("Scenario_QA") ?? null,
    issues,
  );
  const farRows = parseFarReconciliation(
    parsedSheets.get("FAR_Reconciliation") ?? null,
    issues,
  );

  const recordsByPeriod: Record<Period, SourceRecord[]> = {
    current: [
      ...parseAssetSheet(
        parsedSheets.get("AS1_Current") ?? null,
        "current",
        issues,
      ),
      ...parseProjectSheet(
        parsedSheets.get("AS2_Current") ?? null,
        "current",
        "AS2",
        issues,
      ),
      ...parseProjectSheet(
        parsedSheets.get("AS3_Current") ?? null,
        "current",
        "AS3",
        issues,
      ),
    ],
    prior: [
      ...parseAssetSheet(
        parsedSheets.get("AS1_Prior") ?? null,
        "prior",
        issues,
      ),
      ...parseProjectSheet(
        parsedSheets.get("AS2_Prior") ?? null,
        "prior",
        "AS2",
        issues,
      ),
      ...parseProjectSheet(
        parsedSheets.get("AS3_Prior") ?? null,
        "prior",
        "AS3",
        issues,
      ),
    ],
    budget: [
      ...parseAssetSheet(
        parsedSheets.get("Budget_AS1") ?? null,
        "budget",
        issues,
      ),
      ...parseProjectSheet(
        parsedSheets.get("Budget_AS2") ?? null,
        "budget",
        "AS2",
        issues,
      ),
      ...parseProjectSheet(
        parsedSheets.get("Budget_AS3") ?? null,
        "budget",
        "AS3",
        issues,
      ),
    ],
  };

  validateSourceRecords(recordsByPeriod, changesById, buildings, issues);
  validateProjectChangeLinks(recordsByPeriod, projectChanges, issues);

  const rawProjectMaps = makeProjectMaps(recordsByPeriod);
  const farLinks = validateFarLinks(
    farRows,
    recordsByPeriod,
    rawProjectMaps,
    issues,
  );
  validateCapitalisationRows(recordsByPeriod, farLinks, issues);

  if (issues.length > 0) throw new WorkbookValidationError(issues);

  const preparedRecords = prepareAnalysisRecords(
    recordsByPeriod,
    changesById,
    farLinks,
    issues,
  );
  if (preparedRecords.length > 100) {
    addIssue(
      issues,
      cellLocation(
        "Workbook",
        null,
        null,
        "ANALYSIS_RECORD_LIMIT",
        `This workbook maps to ${preparedRecords.length} analysis records; the deterministic API supports at most 100. No records were truncated.`,
      ),
    );
  }
  if (issues.length > 0) throw new WorkbookValidationError(issues);

  const projectsForPeriod = (
    comparisonPeriod: "prior" | "budget",
  ): DepreciationProjectComparisonInput[] =>
    preparedRecords.map((record) => ({
      projectId: record.id,
      project: record.name,
      region: record.region,
      building: record.building,
      analystCategory: record.category,
      current: {
        actualsJanOct: yearActuals(record.monthsByPeriod.current).map(toUsd),
        forecastNovDec: yearForecast(record.monthsByPeriod.current).map(toUsd),
      },
      comparisonMonthlyValues: record.monthsByPeriod[comparisonPeriod].map(toUsd),
    }));
  const projectsByComparison: ParsedWorkbookAnalysis["projectsByComparison"] = {
    [VARIANCE_COMPARISONS[0]]: projectsForPeriod("prior"),
    [VARIANCE_COMPARISONS[1]]: projectsForPeriod("budget"),
  };
  const projects = projectsByComparison[comparison];

  const monthlyTrend: WorkbookMonthlyTrendPoint[] = MONTHS.map(
    (month, monthIndex) => ({
      month,
      byRegion: VARIANCE_REGIONS.map((region) => {
        const totalCents = (period: Period) =>
          sumCents(
            preparedRecords
              .filter((record) => record.region === region)
              .map((record) => record.monthsByPeriod[period][monthIndex] ?? 0),
          );
        return {
          region,
          currentForecastUsd: toUsd(totalCents("current")),
          priorMonthForecastUsd: toUsd(totalCents("prior")),
          approvedBudgetUsd: toUsd(totalCents("budget")),
        };
      }),
    }),
  );

  const sourceTotalsByBuilding = totalByBuilding(preparedRecords);
  const controlReconciliation = reconcileControlSummary(
    controls,
    buildings,
    sourceTotalsByBuilding,
  );
  const farChecks = createFarChecks(farRows, farLinks, rawProjectMaps);
  const ytdResult = checkYtdActualConsistency(preparedRecords);
  const qaChecks = evaluateQaChecks(
    qaRows,
    recordsByPeriod,
    projectChanges,
    rawProjectMaps,
    controlReconciliation,
    ytdResult,
  );
  const scenarioChecks = evaluateScenarioChecks(
    scenarioRows,
    changesById,
    rawProjectMaps,
    preparedRecords,
    farChecks,
    ytdResult,
  );

  const reportedCheckStatuses = [
    ...qaChecks.map((check) =>
      check.reportedStatus.toUpperCase() === "PASS"
        ? check.computedStatus
        : "FAIL",
    ),
    ...scenarioChecks.map((check) =>
      check.reportedStatus.toUpperCase() === "PASS"
        ? check.computedStatus
        : "FAIL",
    ),
    ...farChecks.map((check) => check.computedStatus),
  ];
  const farStatus = farChecks.every(
    (check) =>
      check.computedStatus === "PASS" &&
      check.reportedStatus.toUpperCase() === "PASS",
  )
    ? "PASS"
    : "FAIL";
  const percentageStatus = "UNVERIFIED" as const;
  const percentageDetail =
    "Control_Summary columns I (Current_vs_Prior_Pct) and K (Current_vs_Budget_Pct) are validated as finite numbers only. Their formula definitions are undocumented, so neither column is reconciled.";
  const hasHardFailure =
    controlReconciliation.status === "FAIL" ||
    reportedCheckStatuses.includes("FAIL");
  const hasWarnings =
    reportedCheckStatuses.some(
      (status) => status === "WARNING" || status === "UNVERIFIED",
    ) ||
    percentageStatus === "UNVERIFIED";
  const reconciliationStatus: WorkbookReconciliationStatus = hasHardFailure
    ? "FAIL"
    : hasWarnings
      ? "WARNING"
      : "PASS";
  const warnings = [
    ...qaChecks
      .filter((check) => check.computedStatus !== "PASS")
      .map((check) => check.detail),
    ...scenarioChecks
      .filter((check) => check.computedStatus !== "PASS")
      .map((check) => check.detail),
    ...farChecks
      .filter((check) => check.computedStatus !== "PASS")
      .map(
        (check) =>
          `FAR reconciliation for ${check.projectId}: ${check.detail}`,
      ),
    ...(controlReconciliation.status === "FAIL"
      ? ["One or more source totals do not match Control_Summary."]
      : []),
    percentageDetail,
  ];

  const categoryCounts = Object.fromEntries(
    ANALYST_CATEGORIES.map((category) => [
      category,
      projectChanges.filter((change) => change.category === category).length,
    ]),
  ) as Record<AnalystCategory, number>;
  const sourceRows = {
    current: recordsByPeriod.current.length,
    prior: recordsByPeriod.prior.length,
    budget: recordsByPeriod.budget.length,
  };
  const unlinkedAssetIds = new Set(
    recordsByPeriod.current
      .filter(
        (record) =>
          record.schedule === "AS1" &&
          record.linkedProjectId === null &&
          !farLinks.has(record.recordId),
      )
      .map((record) => record.recordId),
  );

  return {
    projects,
    projectsByComparison,
    monthlyTrend,
    validation: {
      status: reconciliationStatus === "PASS" ? "PASS" : "WARNING",
      validatedSheetCount: REQUIRED_SHEETS.length,
      sourceRowsCurrent: sourceRows.current,
      sourceRowsPrior: sourceRows.prior,
      sourceRowsBudget: sourceRows.budget,
      projectChangeRows: projectChanges.length,
      analysisRecords: preparedRecords.length,
      farAssetsMerged: farLinks.size,
      unlinkedAs1AssetsClassifiedFar: unlinkedAssetIds.size,
      categoryCounts,
      warnings,
    },
    reconciliation: {
      ...controlReconciliation,
      status: reconciliationStatus,
      dollarControlStatus: controlReconciliation.status,
      farStatus,
      percentageStatus,
      percentageDetail,
      qaChecks,
      scenarioChecks,
      farChecks,
    },
    recordLineage: preparedRecords.map((record) => ({
      projectId: record.id,
      project: record.name,
      sourceSchedules: [...new Set(record.sourceSchedules)],
      sourceRecordIds: record.sourceRecordIds,
      linkedProjectIds: record.linkedProjectIds,
      analystCategory: record.category,
      categorySource: record.categorySource,
    })),
  };
}

function validateSourceRecords(
  recordsByPeriod: Record<Period, SourceRecord[]>,
  changesById: Map<string, ProjectChange>,
  buildings: BuildingMaster[],
  issues: WorkbookIssue[],
): void {
  for (const records of Object.values(recordsByPeriod)) {
    const seenProjectIds = new Map<string, SourceRecord>();
    for (const record of records) {
      if (!isLocationInMaster(record, buildings)) {
        addIssue(
          issues,
          cellLocation(
            record.schedule === "AS1"
              ? `AS1_${record.period === "current" ? "Current" : record.period === "prior" ? "Prior" : "Budget"}`
              : `${record.schedule}_${record.period === "current" ? "Current" : record.period === "prior" ? "Prior" : "Budget"}`,
            record.row,
            "Building",
            "BUILDING_NOT_IN_MASTER",
            "Region, country, building, and cost centre must match Building_Master.",
          ),
        );
      }

      if (record.schedule !== "AS1") {
        if (seenProjectIds.has(record.recordId)) {
          addIssue(
            issues,
            cellLocation(
              `${record.schedule}_${record.period}`,
              record.row,
              "Project_ID",
              "DUPLICATE_PROJECT_ID",
              "Project_ID must be unique across AS2 and AS3 in each snapshot.",
            ),
          );
        } else {
          seenProjectIds.set(record.recordId, record);
        }
        const change = changesById.get(record.recordId);
        if (!change) {
          addIssue(
            issues,
            cellLocation(
              `${record.schedule}_${record.period}`,
              record.row,
              "Project_ID",
              "MISSING_PROJECT_CHANGE",
              "Each AS2/AS3 project must have an analyst classification in Project_Changes.",
            ),
          );
          continue;
        }
        record.category = change.category;
        record.categorySource = "Project_Changes";
        if (change.source !== record.schedule) {
          addIssue(
            issues,
            cellLocation(
              "Project_Changes",
              change.row,
              "Source",
              "PROJECT_SOURCE_MISMATCH",
              `Project_Changes identifies ${record.recordId} as ${change.source}, but its schedule is ${record.schedule}.`,
            ),
          );
        }
      } else if (record.linkedProjectId) {
        const change = changesById.get(record.linkedProjectId);
        if (!change) {
          addIssue(
            issues,
            cellLocation(
              `AS1_${record.period === "current" ? "Current" : record.period === "prior" ? "Prior" : "Budget"}`,
              record.row,
              "Linked_Project_ID",
              "UNMATCHED_LINKED_PROJECT",
              "Linked_Project_ID must match a Project_Changes project ID.",
            ),
          );
          continue;
        }
        record.category = change.category;
        record.categorySource = "Project_Changes";
      } else {
        // Start_Here explicitly defines AS1 as the capitalized FAR asset
        // register. Unlinked records keep their own Asset_IDs and do not
        // inherit a project classification.
        record.category = "FAR";
        record.categorySource = "AS1_FAR_source_schedule";
      }
    }
  }
}

function validateProjectChangeLinks(
  recordsByPeriod: Record<Period, SourceRecord[]>,
  projectChanges: ProjectChange[],
  issues: WorkbookIssue[],
): void {
  const currentProjects = new Map(
    recordsByPeriod.current
      .filter((record) => record.schedule !== "AS1")
      .map((record) => [record.recordId, record]),
  );
  const priorProjects = new Map(
    recordsByPeriod.prior
      .filter((record) => record.schedule !== "AS1")
      .map((record) => [record.recordId, record]),
  );
  for (const change of projectChanges) {
    const current = currentProjects.get(change.projectId);
    const prior = priorProjects.get(change.projectId);
    const reference = current ?? prior;
    const missingCurrentIsExplicitCancellation =
      !current &&
      change.category === "Cancelled Project" &&
      prior !== undefined;
    if (!reference || (!current && !missingCurrentIsExplicitCancellation)) {
      addIssue(
        issues,
        cellLocation(
          "Project_Changes",
          change.row,
          "Project_ID",
          "UNMATCHED_PROJECT_CHANGE",
          "Project_Changes ID must match a current project, or a prior project explicitly marked cancelled.",
        ),
      );
      continue;
    }
    if (
      reference.schedule !== change.source ||
      reference.region !== change.region ||
      reference.country !== change.country ||
      reference.building !== change.building ||
      reference.costCentre !== change.costCentre
    ) {
      addIssue(
        issues,
        cellLocation(
          "Project_Changes",
          change.row,
          "Project_ID",
          "PROJECT_METADATA_MISMATCH",
          "Project_Changes source and location must match the current AS2/AS3 project schedule.",
        ),
      );
    }
  }

}

function makeProjectMaps(
  recordsByPeriod: Record<Period, SourceRecord[]>,
): Record<Period, Map<string, SourceRecord>> {
  return {
    current: new Map(
      recordsByPeriod.current
        .filter((record) => record.schedule !== "AS1")
        .map((record) => [record.recordId, record]),
    ),
    prior: new Map(
      recordsByPeriod.prior
        .filter((record) => record.schedule !== "AS1")
        .map((record) => [record.recordId, record]),
    ),
    budget: new Map(
      recordsByPeriod.budget
        .filter((record) => record.schedule !== "AS1")
        .map((record) => [record.recordId, record]),
    ),
  };
}

function validateFarLinks(
  farRows: FarRecord[],
  recordsByPeriod: Record<Period, SourceRecord[]>,
  projectMaps: Record<Period, Map<string, SourceRecord>>,
  issues: WorkbookIssue[],
): Map<string, FarLink> {
  const currentAssets = recordsByPeriod.current.filter(
    (record) => record.schedule === "AS1",
  );
  const links = new Map<string, FarLink>();
  const usedAssetIds = new Set<string>();
  for (const far of farRows) {
    const candidates = currentAssets.filter(
      (asset) =>
        asset.linkedProjectId === far.projectId &&
        asset.capexCents === far.capitalisedCapexCents,
    );
    if (candidates.length !== 1) {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          far.row,
          "Project_ID",
          "FAR_ASSET_LINK",
          "Each FAR reconciliation row must link to exactly one AS1_Current asset by Linked_Project_ID and Capitalised_Capex_USD.",
        ),
      );
      continue;
    }
    const asset = candidates[0];
    const project = projectMaps.current.get(far.projectId);
    const priorProject = projectMaps.prior.get(far.projectId);
    const budgetProject = projectMaps.budget.get(far.projectId);
    if (!project || !priorProject || !budgetProject) {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          far.row,
          "Project_ID",
          "FAR_PROJECT_MISSING",
          "A capitalized FAR asset must match a project row in current, prior, and budget schedules.",
        ),
      );
      continue;
    }
    if (
      project.schedule !== far.source ||
      project.region !== asset.region ||
      project.country !== asset.country ||
      project.building !== asset.building ||
      project.costCentre !== asset.costCentre
    ) {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          far.row,
          "Project_ID",
          "FAR_LOCATION_MISMATCH",
          "The capitalized FAR asset must match its originating project's source and building before the two records can be combined.",
        ),
      );
      continue;
    }
    if (usedAssetIds.has(asset.recordId)) {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          far.row,
          "Project_ID",
          "FAR_ASSET_REUSED",
          "A capitalized FAR asset can be linked to only one project.",
        ),
      );
      continue;
    }
    usedAssetIds.add(asset.recordId);
    links.set(asset.recordId, { far, asset });
  }
  return links;
}

function validateCapitalisationRows(
  recordsByPeriod: Record<Period, SourceRecord[]>,
  farLinks: Map<string, FarLink>,
  issues: WorkbookIssue[],
): void {
  for (const asset of recordsByPeriod.current.filter(
    (record) => record.schedule === "AS1" && (record.capexCents ?? 0) > 0,
  )) {
    if (!farLinks.has(asset.recordId)) {
      addIssue(
        issues,
        cellLocation(
          "AS1_Current",
          asset.row,
          "Capitalised_Capex_USD",
          "UNRECONCILED_CAPITALISATION",
          "Capitalized AS1 capex must have a matching FAR_Reconciliation row; it will not be silently grouped.",
        ),
      );
    }
  }
}

function prepareAnalysisRecords(
  recordsByPeriod: Record<Period, SourceRecord[]>,
  changesById: Map<string, ProjectChange>,
  farLinks: Map<string, FarLink>,
  issues: WorkbookIssue[],
): PreparedRecord[] {
  const periodMaps: Record<Period, Map<string, SourceRecord>> = {
    current: new Map(),
    prior: new Map(),
    budget: new Map(),
  };
  const farAssetIds = new Set(farLinks.keys());
  for (const period of ["current", "prior", "budget"] as const) {
    for (const record of recordsByPeriod[period]) {
      if (record.schedule === "AS1" && farAssetIds.has(record.recordId)) {
        continue;
      }
      if (periodMaps[period].has(record.key)) {
        addIssue(
          issues,
          cellLocation(
            record.schedule === "AS1"
              ? `AS1_${period === "current" ? "Current" : period === "prior" ? "Prior" : "Budget"}`
              : `${record.schedule}_${period === "current" ? "Current" : period === "prior" ? "Prior" : "Budget"}`,
            record.row,
            record.schedule === "AS1" ? "Asset_ID" : "Project_ID",
            "DUPLICATE_RECORD_ID",
            "The same analysis record ID appears more than once in a snapshot.",
          ),
        );
        continue;
      }
      periodMaps[period].set(record.key, record);
    }
  }

  const keys = new Set([
    ...periodMaps.current.keys(),
    ...periodMaps.prior.keys(),
    ...periodMaps.budget.keys(),
  ]);
  const prepared: PreparedRecord[] = [];

  for (const key of keys) {
    const currentRecord = periodMaps.current.get(key);
    const priorRecord = periodMaps.prior.get(key);
    const budgetRecord = periodMaps.budget.get(key);
    const base = currentRecord ?? priorRecord ?? budgetRecord;
    if (!base || !base.category || !base.categorySource) continue;

    const change = changesById.get(
      base.schedule === "AS1"
        ? (base.linkedProjectId ?? "")
        : base.recordId,
    );
    const explicitlyCancelled =
      base.category === "Cancelled Project" &&
      Boolean(change && /cancel/i.test(change.currentStatus));
    const explicitlyNew =
      base.category === "New Project" &&
      Boolean(
        change &&
          /(not|no prior|none)/i.test(change.priorStatus),
      );

    for (const [period, record] of [
      ["current", currentRecord],
      ["prior", priorRecord],
      ["budget", budgetRecord],
    ] as const) {
      if (!record) continue;
      if (
        record.region !== base.region ||
        record.country !== base.country ||
        record.building !== base.building ||
        record.costCentre !== base.costCentre ||
        record.name !== base.name ||
        record.linkedProjectId !== base.linkedProjectId
      ) {
        addIssue(
          issues,
          cellLocation(
            record.schedule === "AS1"
              ? `AS1_${period === "current" ? "Current" : period === "prior" ? "Prior" : "Budget"}`
              : `${record.schedule}_${period === "current" ? "Current" : period === "prior" ? "Prior" : "Budget"}`,
            record.row,
            record.schedule === "AS1" ? "Asset_ID" : "Project_ID",
            "SNAPSHOT_METADATA_MISMATCH",
            "A stable asset/project ID must keep the same name and location across snapshots.",
          ),
        );
      }
      if (record.category !== base.category) {
        addIssue(
          issues,
          cellLocation(
            record.schedule === "AS1"
              ? `AS1_${period === "current" ? "Current" : period === "prior" ? "Prior" : "Budget"}`
              : `${record.schedule}_${period === "current" ? "Current" : period === "prior" ? "Prior" : "Budget"}`,
            record.row,
            record.schedule === "AS1" ? "Linked_Project_ID" : "Project_ID",
            "CATEGORY_MISMATCH",
            "Analyst category must remain consistent across snapshots.",
          ),
        );
      }
    }

    if (!budgetRecord) {
      addIssue(
        issues,
        cellLocation(
          base.schedule === "AS1" ? "Budget_AS1" : `Budget_${base.schedule}`,
          null,
          base.schedule === "AS1" ? "Asset_ID" : "Project_ID",
          "MISSING_BUDGET_RECORD",
          "An absent approved-budget record has no explicit workbook rule and cannot be defaulted to zero.",
        ),
      );
      continue;
    }
    if (!currentRecord && (!explicitlyCancelled || !priorRecord)) {
      addIssue(
        issues,
        cellLocation(
          base.schedule === "AS1" ? "AS1_Current" : `${base.schedule}_Current`,
          null,
          base.schedule === "AS1" ? "Asset_ID" : "Project_ID",
          "UNSUPPORTED_ABSENT_RECORD",
          "A missing current record is treated as zero only when Project_Changes marks it cancelled and a prior row supplies Jan–Oct actuals.",
        ),
      );
      continue;
    }
    if (!priorRecord && !explicitlyNew) {
      addIssue(
        issues,
        cellLocation(
          base.schedule === "AS1" ? "AS1_Prior" : `${base.schedule}_Prior`,
          null,
          base.schedule === "AS1" ? "Asset_ID" : "Project_ID",
          "UNSUPPORTED_ABSENT_RECORD",
          "A missing prior record is treated as zero only when Project_Changes explicitly marks it as a new project.",
        ),
      );
      continue;
    }

    const currentMonths = currentRecord
      ? [...currentRecord.monthsCents]
      : [
          ...yearActuals(priorRecord!.monthsCents),
          0,
          0,
        ];
    const priorMonths = priorRecord
      ? [...priorRecord.monthsCents]
      : emptyMonths();
    const budgetMonths = [...budgetRecord.monthsCents];

    prepared.push({
      id: base.key,
      name: base.name,
      region: base.region,
      building: base.building,
      category: base.category,
      categorySource: base.categorySource,
      sourceSchedules: [base.schedule],
      sourceRecordIds: [base.recordId],
      linkedProjectIds: base.linkedProjectId
        ? [base.linkedProjectId]
        : [],
      monthsByPeriod: {
        current: currentMonths,
        prior: priorMonths,
        budget: budgetMonths,
      },
      locationKey: locationKey(
        base.region,
        base.building,
        base.costCentre,
      ),
    });
  }

  const preparedById = new Map(prepared.map((record) => [record.id, record]));
  for (const { far, asset } of farLinks.values()) {
    const project = preparedById.get(far.projectId);
    if (!project) {
      addIssue(
        issues,
        cellLocation(
          "FAR_Reconciliation",
          far.row,
          "Project_ID",
          "FAR_ANALYSIS_RECORD_MISSING",
          "The originating project could not be mapped to one analysis record.",
        ),
      );
      continue;
    }
    for (let month = 0; month < MONTHS.length; month += 1) {
      project.monthsByPeriod.current[month] += asset.monthsCents[month];
    }
    project.sourceSchedules.push("AS1");
    project.sourceRecordIds.push(asset.recordId);
    if (asset.linkedProjectId) {
      project.linkedProjectIds.push(asset.linkedProjectId);
    }
  }

  return prepared;
}

type BuildingTotals = {
  region: VarianceRegion;
  building: string;
  currentCents: number;
  priorCents: number;
  budgetCents: number;
};

type ControlReconciliation = Omit<
  Pick<
    ParsedWorkbookAnalysis["reconciliation"],
    "status" | "sourceTotals" | "controlTotals" | "differences" | "byBuilding"
  >,
  "status"
> & { status: "PASS" | "FAIL" };

function totalByBuilding(
  records: PreparedRecord[],
): Map<string, BuildingTotals> {
  const totals = new Map<string, BuildingTotals>();
  for (const record of records) {
    const existing = totals.get(record.locationKey) ?? {
      region: record.region,
      building: record.building,
      currentCents: 0,
      priorCents: 0,
      budgetCents: 0,
    };
    existing.currentCents += sumCents(record.monthsByPeriod.current);
    existing.priorCents += sumCents(record.monthsByPeriod.prior);
    existing.budgetCents += sumCents(record.monthsByPeriod.budget);
    totals.set(record.locationKey, existing);
  }
  return totals;
}

function periodTotalsFromCents(
  currentCents: number,
  priorCents: number,
  budgetCents: number,
  currentVsPriorCents = currentCents - priorCents,
  currentVsBudgetCents = currentCents - budgetCents,
): WorkbookPeriodTotals {
  return {
    currentFy2026Usd: toUsd(currentCents),
    priorFy2026Usd: toUsd(priorCents),
    budgetFy2026Usd: toUsd(budgetCents),
    currentVsPriorUsd: toUsd(currentVsPriorCents),
    currentVsBudgetUsd: toUsd(currentVsBudgetCents),
  };
}

function reconcileControlSummary(
  controlRows: ControlRecord[],
  buildings: BuildingMaster[],
  sourceByBuilding: Map<string, BuildingTotals>,
): ControlReconciliation {
  const controlByBuilding = new Map(
    controlRows.map((row) => [
      locationKey(row.region, row.building, row.costCentre),
      row,
    ]),
  );
  const masterByBuilding = new Map(
    buildings.map((row) => [
      locationKey(row.region, row.building, row.costCentre),
      row,
    ]),
  );
  const allKeys = new Set([
    ...masterByBuilding.keys(),
    ...controlByBuilding.keys(),
    ...sourceByBuilding.keys(),
  ]);
  const byBuilding: WorkbookBuildingReconciliation[] = [];
  let allBuildingChecksPass = true;

  for (const key of allKeys) {
    const master = masterByBuilding.get(key);
    const control = controlByBuilding.get(key);
    const source = sourceByBuilding.get(key);
    const region = control?.region ?? source?.region ?? master?.region;
    const building = control?.building ?? source?.building ?? master?.building;
    if (!region || !building) continue;

    const sourceCurrent = source?.currentCents ?? 0;
    const sourcePrior = source?.priorCents ?? 0;
    const sourceBudget = source?.budgetCents ?? 0;
    const sourceTotals = periodTotalsFromCents(
      sourceCurrent,
      sourcePrior,
      sourceBudget,
    );
    const controlTotals = control
      ? periodTotalsFromCents(
          control.currentCents,
          control.priorCents,
          control.budgetCents,
          control.currentVsPriorCents,
          control.currentVsBudgetCents,
        )
      : periodTotalsFromCents(0, 0, 0, 0, 0);
    const differences: WorkbookPeriodTotals = {
      currentFy2026Usd: toUsd(sourceCurrent - (control?.currentCents ?? 0)),
      priorFy2026Usd: toUsd(sourcePrior - (control?.priorCents ?? 0)),
      budgetFy2026Usd: toUsd(sourceBudget - (control?.budgetCents ?? 0)),
      currentVsPriorUsd: toUsd(
        sourceCurrent -
          sourcePrior -
          (control?.currentVsPriorCents ?? 0),
      ),
      currentVsBudgetUsd: toUsd(
        sourceCurrent -
          sourceBudget -
          (control?.currentVsBudgetCents ?? 0),
      ),
    };
    const validMaster = Boolean(master);
    const validControl = Boolean(control);
    const buildingPass =
      validMaster &&
      validControl &&
      Object.values(differences).every(
        (difference) => Math.abs(difference) <= 0.01,
      );
    if (!buildingPass) allBuildingChecksPass = false;

    byBuilding.push({
      region,
      building,
      sourceTotals,
      controlTotals,
      differences,
      status: buildingPass ? "PASS" : "FAIL",
    });
  }

  const sourceCurrent = [...sourceByBuilding.values()].reduce(
    (sum, row) => sum + row.currentCents,
    0,
  );
  const sourcePrior = [...sourceByBuilding.values()].reduce(
    (sum, row) => sum + row.priorCents,
    0,
  );
  const sourceBudget = [...sourceByBuilding.values()].reduce(
    (sum, row) => sum + row.budgetCents,
    0,
  );
  const controlCurrent = controlRows.reduce(
    (sum, row) => sum + row.currentCents,
    0,
  );
  const controlPrior = controlRows.reduce(
    (sum, row) => sum + row.priorCents,
    0,
  );
  const controlBudget = controlRows.reduce(
    (sum, row) => sum + row.budgetCents,
    0,
  );
  const controlCurrentVsPrior = controlRows.reduce(
    (sum, row) => sum + row.currentVsPriorCents,
    0,
  );
  const controlCurrentVsBudget = controlRows.reduce(
    (sum, row) => sum + row.currentVsBudgetCents,
    0,
  );
  const sourceTotals = periodTotalsFromCents(
    sourceCurrent,
    sourcePrior,
    sourceBudget,
  );
  const controlTotals = periodTotalsFromCents(
    controlCurrent,
    controlPrior,
    controlBudget,
    controlCurrentVsPrior,
    controlCurrentVsBudget,
  );
  const differences: WorkbookPeriodTotals = {
    currentFy2026Usd: toUsd(sourceCurrent - controlCurrent),
    priorFy2026Usd: toUsd(sourcePrior - controlPrior),
    budgetFy2026Usd: toUsd(sourceBudget - controlBudget),
    currentVsPriorUsd: toUsd(
      sourceCurrent - sourcePrior - controlCurrentVsPrior,
    ),
    currentVsBudgetUsd: toUsd(
      sourceCurrent - sourceBudget - controlCurrentVsBudget,
    ),
  };
  const totalsPass = Object.values(differences).every(
    (difference) => Math.abs(difference) <= 0.01,
  );

  return {
    status: totalsPass && allBuildingChecksPass ? "PASS" : "FAIL",
    sourceTotals,
    controlTotals,
    differences,
    byBuilding,
  };
}

function createFarChecks(
  farRows: FarRecord[],
  farLinks: Map<string, FarLink>,
  projectMaps: Record<Period, Map<string, SourceRecord>>,
): WorkbookFarCheck[] {
  return farRows.map((far) => {
    const link = [...farLinks.values()].find(
      (candidate) => candidate.far.projectId === far.projectId,
    );
    const asset = link?.asset;
    const currentProject = projectMaps.current.get(far.projectId);
    const priorProject = projectMaps.prior.get(far.projectId);
    const capexDifference =
      far.priorProjectCapexCents -
      far.capitalisedCapexCents -
      far.remainingProjectCapexCents;
    const remainingProjectCapexDifference =
      (currentProject?.capexCents ?? 0) -
      far.remainingProjectCapexCents;
    const novemberDifference =
      (asset?.monthsCents[10] ?? 0) +
      (currentProject?.monthsCents[10] ?? 0) -
      far.expectedNovCents;
    const decemberDifference =
      (asset?.monthsCents[11] ?? 0) +
      (currentProject?.monthsCents[11] ?? 0) -
      far.expectedDecCents;
    const assetCapexMatches =
      asset?.capexCents === far.capitalisedCapexCents;
    const monthlyComponentsMatch =
      asset?.monthsCents[10] === far.farNovCents &&
      currentProject?.monthsCents[10] === far.projectNovCents &&
      asset?.monthsCents[11] === far.farDecCents &&
      currentProject?.monthsCents[11] === far.projectDecCents;
    const uelMatches =
      priorProject?.uelPriorCents === far.priorUelCents &&
      currentProject?.uelCents === far.currentUelCents;
    const reportedStatuses = [
      far.capexStatus,
      far.novStatus,
      far.decStatus,
    ];
    const computedPass =
      equalCents(capexDifference, 0) &&
      equalCents(remainingProjectCapexDifference, 0) &&
      equalCents(novemberDifference, 0) &&
      equalCents(decemberDifference, 0) &&
      assetCapexMatches &&
      monthlyComponentsMatch &&
      uelMatches;
    const reportedPass = reportedStatuses.every(
      (status) => status.toUpperCase() === "PASS",
    );
    const detail = computedPass
      ? "Capitalized capex, remaining project capex, useful life, and November–December depreciation tie to the linked schedules."
      : [
          !equalCents(capexDifference, 0)
            ? `Capex split differs by ${formatCents(capexDifference)}`
            : null,
          !equalCents(remainingProjectCapexDifference, 0)
            ? `Current project capex differs from remaining capex by ${formatCents(remainingProjectCapexDifference)}`
            : null,
          !equalCents(novemberDifference, 0)
            ? `November total differs by ${formatCents(novemberDifference)}`
            : null,
          !equalCents(decemberDifference, 0)
            ? `December total differs by ${formatCents(decemberDifference)}`
            : null,
          !assetCapexMatches ? "AS1 capitalized capex differs from FAR_Reconciliation" : null,
          !monthlyComponentsMatch
            ? "One or more FAR/project monthly components differ from FAR_Reconciliation"
            : null,
          !uelMatches ? "Useful-life values differ from the project schedules" : null,
          !reportedPass ? "Workbook check cells do not all report PASS" : null,
        ]
          .filter((part): part is string => Boolean(part))
          .join("; ");

    return {
      projectId: far.projectId,
      source: far.source,
      assetId: asset?.recordId ?? "",
      capexDifferenceUsd: toUsd(capexDifference),
      remainingProjectCapexDifferenceUsd: toUsd(
        remainingProjectCapexDifference,
      ),
      novemberDifferenceUsd: toUsd(novemberDifference),
      decemberDifferenceUsd: toUsd(decemberDifference),
      reportedStatus: reportedPass ? "PASS" : reportedStatuses.join(" / "),
      computedStatus: computedPass && reportedPass ? "PASS" : "FAIL",
      detail,
    };
  });
}

type YtdConsistency = {
  matchedRecords: number;
  mismatchedMonths: number;
  bySchedule: Record<Schedule, { matchedRecords: number; mismatchedMonths: number }>;
};

function checkYtdActualConsistency(
  records: PreparedRecord[],
): YtdConsistency {
  const bySchedule: YtdConsistency["bySchedule"] = {
    AS1: { matchedRecords: 0, mismatchedMonths: 0 },
    AS2: { matchedRecords: 0, mismatchedMonths: 0 },
    AS3: { matchedRecords: 0, mismatchedMonths: 0 },
  };
  for (const record of records) {
    const schedule =
      record.sourceSchedules.includes("AS1") &&
      record.sourceSchedules.length > 1
        ? record.sourceSchedules.find((source) => source !== "AS1")!
        : record.sourceSchedules[0];
    if (!schedule) continue;
    bySchedule[schedule].matchedRecords += 1;
    for (let month = 0; month < 10; month += 1) {
      if (
        record.monthsByPeriod.current[month] !==
        record.monthsByPeriod.prior[month]
      ) {
        bySchedule[schedule].mismatchedMonths += 1;
      }
    }
  }
  return {
    matchedRecords: Object.values(bySchedule).reduce(
      (sum, result) => sum + result.matchedRecords,
      0,
    ),
    mismatchedMonths: Object.values(bySchedule).reduce(
      (sum, result) => sum + result.mismatchedMonths,
      0,
    ),
    bySchedule,
  };
}

function evaluateQaChecks(
  qaRows: QaRecord[],
  recordsByPeriod: Record<Period, SourceRecord[]>,
  projectChanges: ProjectChange[],
  projectMaps: Record<Period, Map<string, SourceRecord>>,
  control: ControlReconciliation,
  ytd: YtdConsistency,
): WorkbookControlCheck[] {
  const allProjectIds = new Set(
    (["current", "prior", "budget"] as const).flatMap((period) =>
      recordsByPeriod[period]
      .filter((record) => record.schedule !== "AS1")
      .map((record) => record.recordId),
    ),
  );
  const changeIds = new Set(projectChanges.map((change) => change.projectId));
  const currentProjectIds = new Set(projectMaps.current.keys());
  const priorProjectIds = new Set(projectMaps.prior.keys());
  const changesById = new Map(
    projectChanges.map((change) => [change.projectId, change]),
  );
  const timingDateMismatches = projectChanges.filter((change) => {
    const current = projectMaps.current.get(change.projectId);
    const prior = projectMaps.prior.get(change.projectId);
    return (
      (current &&
        current.completionDate !== change.currentCompletionDate) ||
      (prior && prior.completionDate !== change.priorCompletionDate)
    );
  }).length;
  const categoryCounts = Object.fromEntries(
    ANALYST_CATEGORIES.map((category) => [
      category,
      projectChanges.filter((change) => change.category === category).length,
    ]),
  ) as Record<AnalystCategory, number>;

  return qaRows.map((row) => {
    const normalized = row.check.toLowerCase();
    let computedStatus: WorkbookCheckStatus = "UNVERIFIED";
    let detail =
      "This workbook QA row was not recognized by the v3 validation rules.";
    let differenceUsd: number | null = null;

    const totalPeriod =
      normalized.startsWith("current fy2026 source-to-summary")
        ? "current"
        : normalized.startsWith("prior fy2026 source-to-summary")
          ? "prior"
          : normalized.startsWith("budget fy2026 source-to-summary")
            ? "budget"
            : null;
    if (totalPeriod) {
      const sourceValue =
        totalPeriod === "current"
          ? control.sourceTotals.currentFy2026Usd
          : totalPeriod === "prior"
            ? control.sourceTotals.priorFy2026Usd
            : control.sourceTotals.budgetFy2026Usd;
      const controlValue =
        totalPeriod === "current"
          ? control.controlTotals.currentFy2026Usd
          : totalPeriod === "prior"
            ? control.controlTotals.priorFy2026Usd
            : control.controlTotals.budgetFy2026Usd;
      const amounts = [...row.notes.matchAll(/\$\s*(-?[\d,]+(?:\.\d{1,2})?)/g)]
        .map((match) => Number(match[1].replaceAll(",", "")))
        .filter(Number.isFinite);
      const noteSourceCents =
        amounts.length >= 2 ? Math.round(amounts[0] * 100) : null;
      const noteControlCents =
        amounts.length >= 2 ? Math.round(amounts[1] * 100) : null;
      const sourceCents = Math.round(sourceValue * 100);
      const controlCents = Math.round(controlValue * 100);
      const periodBuildingPass = control.byBuilding.every((building) => {
        const difference =
          totalPeriod === "current"
            ? building.differences.currentFy2026Usd
            : totalPeriod === "prior"
              ? building.differences.priorFy2026Usd
              : building.differences.budgetFy2026Usd;
        return Math.abs(difference) <= 0.01;
      });
      const controlsPass =
        equalCents(sourceCents, controlCents) && periodBuildingPass;
      const noteMatches =
        noteSourceCents !== null &&
        noteControlCents !== null &&
        equalCents(noteSourceCents, sourceCents) &&
        equalCents(noteControlCents, controlCents);
      computedStatus = !controlsPass || row.result.toUpperCase() !== "PASS"
        ? "FAIL"
        : noteMatches
          ? "PASS"
          : "WARNING";
      if (noteSourceCents !== null) {
        differenceUsd = toUsd(sourceCents - noteSourceCents);
      }
      detail =
        computedStatus === "PASS"
          ? `Recomputed source and Control_Summary totals both equal ${formatUsdCents(sourceCents)}.`
          : computedStatus === "WARNING"
            ? `QA_Checks!A${row.row}:C${row.row} is marked PASS, but its literal note cites ${noteSourceCents !== null && noteControlCents !== null ? `${formatUsdCents(noteSourceCents)} and ${formatUsdCents(noteControlCents)}` : "no two readable totals"}. Recomputed source and Control_Summary both equal ${formatUsdCents(sourceCents)}; source-to-note difference ${differenceUsd === null ? "unavailable" : formatUsd(differenceUsd)}.`
            : `Recomputed source is ${formatUsdCents(sourceCents)} and Control_Summary is ${formatUsdCents(controlCents)}; the QA note cites ${amounts.length >= 2 ? `${formatUsd(amounts[0])} and ${formatUsd(amounts[1])}` : "no two readable totals"}.`;
    } else if (/^as[123]_current vs as[123]_prior: jan-oct actual consistency/i.test(normalized)) {
      const schedule = normalized.startsWith("as1_")
        ? "AS1"
        : normalized.startsWith("as2_")
          ? "AS2"
          : "AS3";
      const scheduleResult = ytd.bySchedule[schedule];
      computedStatus =
        scheduleResult.mismatchedMonths === 0 ? "PASS" : "FAIL";
      detail = `${scheduleResult.mismatchedMonths} Jan–Oct month mismatches across ${scheduleResult.matchedRecords} matched records.`;
    } else if (/^as[123]_(current|prior): unique (asset_id|project_id)$/i.test(normalized)) {
      const match = normalized.match(/^as([123])_(current|prior):/);
      const schedule = `AS${match?.[1]}` as Schedule;
      const period = match?.[2] === "current" ? "current" : "prior";
      const duplicates = duplicateCount(
        recordsByPeriod[period].filter(
          (record) => record.schedule === schedule,
        ),
      );
      computedStatus = duplicates === 0 ? "PASS" : "FAIL";
      detail = `${duplicates} duplicate IDs detected in the source schedule.`;
    } else if (normalized.startsWith("project_changes ids match current project schedules")) {
      const unmatchedChanges = [...changeIds].filter(
        (id) =>
          !allProjectIds.has(id) ||
          (!currentProjectIds.has(id) &&
            !(
              changesById.get(id)?.category === "Cancelled Project" &&
              priorProjectIds.has(id)
            )),
      );
      const unclassifiedProjects = [...allProjectIds].filter(
        (id) => !changeIds.has(id),
      );
      const unmatched = unmatchedChanges.length + unclassifiedProjects.length;
      computedStatus = unmatched === 0 ? "PASS" : "FAIL";
      detail = `${unmatched} unmatched or unclassified project IDs.`;
    } else if (normalized.startsWith("timing dates agree between project schedule and change register")) {
      computedStatus =
        timingDateMismatches === 0 ? "PASS" : "FAIL";
      detail = `${timingDateMismatches} current/prior completion-date mismatches.`;
    } else if (normalized.startsWith("all six variance categories represented")) {
      const allPresent = ANALYST_CATEGORIES.every(
        (category) => categoryCounts[category] > 0,
      );
      const noteCountsMatch = Object.entries(CATEGORY_LABELS).every(
        ([label, category]) => {
          const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const match = row.notes.match(
            new RegExp(`${escaped}:\\s*(\\d+)`, "i"),
          );
          return Boolean(match && Number(match[1]) === categoryCounts[category]);
        },
      );
      computedStatus =
        allPresent && noteCountsMatch ? "PASS" : "FAIL";
      detail = ANALYST_CATEGORIES.map(
        (category) => `${category}: ${categoryCounts[category]}`,
      ).join("; ");
    }

    return {
      check: row.check,
      reportedStatus: row.result,
      computedStatus:
        row.result.toUpperCase() === "PASS" && computedStatus === "UNVERIFIED"
          ? "WARNING"
          : computedStatus,
      detail,
      differenceUsd,
    };
  });
}

function duplicateCount(records: SourceRecord[]): number {
  const ids = records.map((record) => record.recordId);
  return ids.length - new Set(ids).size;
}

function evaluateScenarioChecks(
  rows: ScenarioRecord[],
  changesById: Map<string, ProjectChange>,
  projectMaps: Record<Period, Map<string, SourceRecord>>,
  preparedRecords: PreparedRecord[],
  farChecks: WorkbookFarCheck[],
  ytd: YtdConsistency,
): WorkbookControlCheck[] {
  const preparedById = new Map(
    preparedRecords.map((record) => [record.id, record]),
  );

  return rows.map((row) => {
    const normalized = row.scenario.toLowerCase();
    const projectIds = row.testProjectIds
      .split(/[\/,]/)
      .map((value) => value.trim())
      .filter(Boolean);
    let computedStatus: WorkbookCheckStatus = "UNVERIFIED";
    let detail = "This scenario was not recognized by the v3 validation rules.";

    if (normalized === "new project") {
      const projects = projectIds.map((id) => ({
        id,
        change: changesById.get(id),
        record: preparedById.get(id),
      }));
      const pass =
        projects.length > 0 &&
        projects.every(
          ({ change, record }) =>
            change?.category === "New Project" &&
            record !== undefined &&
            allMonthsZero(record.monthsByPeriod.prior) &&
            sumCents(record.monthsByPeriod.current) > 0,
        );
      computedStatus = pass ? "PASS" : "FAIL";
      detail = `${projects.filter(({ change, record }) => change?.category === "New Project" && record && allMonthsZero(record.monthsByPeriod.prior) && sumCents(record.monthsByPeriod.current) > 0).length}/${projects.length} listed new projects have zero prior values and current FY2026 values.`;
    } else if (normalized === "cancelled project") {
      const projects = projectIds.map((id) => ({
        id,
        change: changesById.get(id),
        record: preparedById.get(id),
      }));
      const valid = projects.filter(
        ({ change, record }) =>
          change?.category === "Cancelled Project" &&
          record !== undefined &&
          sumCents(record.monthsByPeriod.prior) > 0 &&
          allMonthsZero(yearForecast(record.monthsByPeriod.current)),
      ).length;
      computedStatus =
        projects.length > 0 && valid === projects.length ? "PASS" : "FAIL";
      detail = `${valid}/${projects.length} listed cancelled projects retain their prior forecast and have zero current November–December forecast.`;
    } else if (normalized === "timing difference") {
      const projects = projectIds.map((id) => ({
        change: changesById.get(id),
        record: preparedById.get(id),
      }));
      const valid = projects.filter(({ change, record }) => {
        if (
          change?.category !== "Timing Difference" ||
          !record
        ) {
          return false;
        }
        const currentForecast = yearForecast(record.monthsByPeriod.current);
        const priorForecast = yearForecast(record.monthsByPeriod.prior);
        return currentForecast.some(
          (value, index) => value !== priorForecast[index],
        );
      }).length;
      computedStatus =
        projects.length > 0 && valid === projects.length ? "PASS" : "FAIL";
      detail = `${valid}/${projects.length} listed timing projects have a November–December movement.`;
    } else if (normalized === "scope increase/decrease") {
      const projects = projectIds.map((id) => ({
        change: changesById.get(id),
        current: projectMaps.current.get(id),
        prior: projectMaps.prior.get(id),
        prepared: preparedById.get(id),
      }));
      const valid = projects.filter(
        ({ change, current, prior, prepared }) =>
          change?.category === "Scope Increase/Decrease" &&
          current?.capexCents !== undefined &&
          prior?.capexCents !== undefined &&
          current.capexCents !== prior.capexCents &&
          prepared !== undefined &&
          yearForecast(prepared.monthsByPeriod.current).some(
            (value, index) =>
              value !== yearForecast(prepared.monthsByPeriod.prior)[index],
          ),
      ).length;
      computedStatus =
        projects.length > 0 && valid === projects.length ? "PASS" : "FAIL";
      detail = `${valid}/${projects.length} listed scope projects show both capex and forecast depreciation movement.`;
    } else if (
      normalized === "far / partial capitalisation" ||
      normalized === "far/partial capitalisation"
    ) {
      const checkedIds = new Set(
        farChecks
          .filter((check) => check.computedStatus === "PASS")
          .map((check) => check.projectId),
      );
      const valid = projectIds.filter((id) => checkedIds.has(id)).length;
      computedStatus =
        projectIds.length > 0 && valid === projectIds.length
          ? "PASS"
          : "FAIL";
      detail = `${valid}/${projectIds.length} listed FAR links pass capex and monthly depreciation reconciliation.`;
    } else if (normalized === "others") {
      const projects = projectIds.map((id) => ({
        change: changesById.get(id),
        record: preparedById.get(id),
      }));
      const valid = projects.filter(({ change, record }) => {
        if (change?.category !== "Others" || !record || !change.reviewStatus) {
          return false;
        }
        const currentForecast = yearForecast(record.monthsByPeriod.current);
        const priorForecast = yearForecast(record.monthsByPeriod.prior);
        return currentForecast.some(
          (value, index) => value !== priorForecast[index],
        );
      }).length;
      computedStatus =
        projects.length > 0 && valid === projects.length ? "PASS" : "FAIL";
      detail = `${valid}/${projects.length} listed Others projects have forecast movement and an analyst review status; no cause is inferred.`;
    } else if (normalized === "jan-oct actual consistency") {
      const schedulesNamed =
        row.testProjectIds.split("/").map((name) => name.trim()).join("/") ===
        "AS1/AS2/AS3";
      const observationCount = row.observed.match(/(\d+)\s+matched/i);
      const notedCount = observationCount ? Number(observationCount[1]) : null;
      const countMatches =
        notedCount === null || notedCount === ytd.matchedRecords;
      computedStatus =
        schedulesNamed &&
        ytd.mismatchedMonths === 0 &&
        countMatches
          ? "PASS"
          : "FAIL";
      detail = `${ytd.mismatchedMonths} Jan–Oct month mismatches across ${ytd.matchedRecords} matched asset/project records.`;
    }

    return {
      check: row.scenario,
      reportedStatus: row.status,
      computedStatus:
        row.status.toUpperCase() === "PASS" && computedStatus === "UNVERIFIED"
          ? "WARNING"
          : computedStatus,
      detail,
      differenceUsd: null,
    };
  });
}

function formatUsdCents(cents: number): string {
  return formatUsd(toUsd(cents));
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCents(cents: number): string {
  return formatUsdCents(cents);
}

