import { desc } from "drizzle-orm";
import {
  db,
  varianceWorkbookSubmissions,
} from "@workspace/db";
import type {
  VarianceComparison,
  VarianceWorkbookAnalysisPayload,
} from "@workspace/api-zod";

export type WorkbookReviewStatus = "pending_unreviewed";

export interface WorkbookSubmissionInput {
  submissionId: string;
  createdAt: Date;
  updatedAt: Date;
  comparison: VarianceComparison;
  filename: string;
  analysisResult: VarianceWorkbookAnalysisPayload;
}

export interface WorkbookSubmissionRecord extends WorkbookSubmissionInput {
  reviewStatus: WorkbookReviewStatus;
}

export interface WorkbookSubmissionStore {
  save(input: WorkbookSubmissionInput): Promise<WorkbookSubmissionRecord>;
  latest(): Promise<WorkbookSubmissionRecord | null>;
}

function fromDatabaseRow(
  row: typeof varianceWorkbookSubmissions.$inferSelect,
): WorkbookSubmissionRecord {
  if (row.reviewStatus !== "pending_unreviewed") {
    throw new Error("Unsupported workbook review status.");
  }

  return {
    submissionId: row.submissionId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    comparison: row.comparison as VarianceComparison,
    filename: row.filename,
    analysisResult: row.analysisResult as VarianceWorkbookAnalysisPayload,
    reviewStatus: "pending_unreviewed",
  };
}

export const databaseWorkbookSubmissionStore: WorkbookSubmissionStore = {
  async save(input) {
    const [row] = await db
      .insert(varianceWorkbookSubmissions)
      .values({
        ...input,
        reviewStatus: "pending_unreviewed",
        reconciliationStatuses: {
          status: input.analysisResult.reconciliation.status,
          dollarControlStatus:
            input.analysisResult.reconciliation.dollarControlStatus,
          farStatus: input.analysisResult.reconciliation.farStatus,
          percentageStatus:
            input.analysisResult.reconciliation.percentageStatus,
        },
      })
      .returning();

    if (!row) throw new Error("Workbook submission was not saved.");
    return fromDatabaseRow(row);
  },

  async latest() {
    const [row] = await db
      .select()
      .from(varianceWorkbookSubmissions)
      .orderBy(desc(varianceWorkbookSubmissions.createdAt))
      .limit(1);

    return row ? fromDatabaseRow(row) : null;
  },
};
