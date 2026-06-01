import { z } from "zod";

export const salesSelectionsSchema = z.object({
  states: z.array(z.string()).describe("Array of state codes"),
  metric: z.string().describe("Metric key (e.g. 'revenue')"),
  period: z.enum(["monthly", "quarterly"]).describe("Period granularity"),
  year: z.string().describe("Year"),
}).describe("The selections object from sales_metric_selector output");

export type SalesSelections = z.infer<typeof salesSelectionsSchema>;