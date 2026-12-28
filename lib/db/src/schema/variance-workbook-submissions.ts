import { index, jsonb, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";

export const varianceWorkbookSubmissions = pgTable(
  "variance_workbook_submissions",
  {
    submissionId: text("submission_id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    comparison: text("comparison").notNull(),
    filename: varchar("filename", { length: 255 }).notNull(),
    reviewStatus: text("review_status").notNull().default("pending_unreviewed"),
    analysisResult: jsonb("analysis_result").$type<unknown>().notNull(),
    reconciliationStatuses: jsonb("reconciliation_statuses").$type<{
      status: string;
      dollarControlStatus: string;
      farStatus: string;
      percentageStatus: string;
    }>().notNull(),
  },
  (table) => [index("variance_workbook_submissions_created_at_idx").on(table.createdAt)],
);
