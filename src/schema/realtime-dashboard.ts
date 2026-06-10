import { z } from "zod";

export const getRealtimeSalesSnapshotInputSchema = {
  metric: z.string().optional().describe("Metric key for the live dashboard snapshot, for example 'revenue'."),
  state: z.string().optional().describe("State code to focus KPI aggregation on, or 'ALL' for the national view."),
};