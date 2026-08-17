/**
 * Client-side shapes of the payloads the apps receive from the server tools.
 * These mirror `selectionsSchema` / `reportSchema` in `src/server.ts`.
 */

export interface SalesSelections {
  states: string[];
  metric: string;
  period: "monthly" | "quarterly";
  year: string;
  selectedStateNames?: { name: string; code: string; region: string }[];
}

export interface SalesReport {
  summary: {
    total: string;
    average: string;
    trend: string;
    totalRaw: number;
    averageRaw: number;
  };
  topState: {
    name: string;
    code: string;
    value: string;
    percentage: string;
  };
  periods: {
    period: string;
    total: string;
    stateValues: Record<string, number>;
  }[];
  states: {
    state: string;
    value: string;
    percentage: string;
  }[];
  stateNames: string[];
}

/** Payload delivered to the visualization app. */
export interface SalesReportPayload {
  selections?: SalesSelections;
  report?: SalesReport;
}

/** Payload delivered to the PDF report app. */
export interface PdfReportPayload {
  pdfBase64?: string;
  fileName?: string;
  fileSize?: number;
  title?: string;
}
