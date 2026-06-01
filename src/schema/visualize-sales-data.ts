import { salesReportSchema } from "./sales-report.js";
import { salesSelectionsSchema } from "./sales-selections.js";

export const visualizeSalesDataInputSchema = {
  selections: salesSelectionsSchema,
  report: salesReportSchema,
};