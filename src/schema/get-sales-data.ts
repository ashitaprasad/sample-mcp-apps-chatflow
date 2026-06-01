import { z } from "zod";

export const getSalesDataInputSchema = {
  states: z.array(z.string()).describe("Array of state codes (e.g. ['MH','TN','KA'])"),
  metric: z.string().describe("Metric key (e.g. 'revenue')"),
  period: z.enum(["monthly", "quarterly"]).describe("Period granularity"),
  year: z.string().describe("Year for the report"),
};