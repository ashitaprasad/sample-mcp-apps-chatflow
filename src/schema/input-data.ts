import { salesReportSchema } from "./sales-report.js";
import { salesSelectionsSchema } from "./sales-selections.js";

export const inputDataSchema = {
  selections: salesSelectionsSchema.optional(),
  report: salesReportSchema.optional(),
};