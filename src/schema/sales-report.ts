import { z } from "zod";

export const salesSummarySchema = z.object({
  total: z.string(),
  average: z.string(),
  trend: z.string(),
  totalRaw: z.number(),
  averageRaw: z.number(),
});

export const topStateSchema = z.object({
  name: z.string(),
  code: z.string(),
  value: z.string(),
  percentage: z.string(),
});

export const salesPeriodSchema = z.object({
  period: z.string(),
  total: z.string(),
  stateValues: z.record(z.string(), z.number()),
});

export const salesStateSchema = z.object({
  state: z.string(),
  value: z.string(),
  percentage: z.string(),
});

export const salesReportSchema = z.object({
  summary: salesSummarySchema,
  topState: topStateSchema,
  periods: z.array(salesPeriodSchema),
  states: z.array(salesStateSchema),
  stateNames: z.array(z.string()).describe("Ordered state names for column headers"),
}).describe("The report object from sales_metric_selector output");

export type SalesReport = z.infer<typeof salesReportSchema>;