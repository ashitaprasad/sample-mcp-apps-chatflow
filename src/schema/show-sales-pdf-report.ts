import { salesReportSchema } from "./sales-report.js";
import { salesSelectionsSchema } from "./sales-selections.js";

export const showSalesPdfReportInputSchema = {
  selections: salesSelectionsSchema,
  report: salesReportSchema,
};