import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";

import { getData } from "./data/sales-data.js";
import { metricShortNames } from "./data/metric-names.js";
import { generateSalesPdf } from "./utils/generate-pdf.js";

const RESOURCE_URI = "ui://sample-mcp-apps-chatflow";

/**
 * Location of the app HTML built by Vite. Works both when running from source
 * via tsx (src/server.ts) and when running the compiled dist/server.js.
 */
const DIST_DIR = import.meta.filename.endsWith(".ts")
  ? path.join(import.meta.dirname, "..", "dist")
  : import.meta.dirname;

/** Reads a single-file app bundle produced by `npm run build:ui`. */
async function readAppHtml(fileName: string): Promise<string> {
  try {
    return await fs.readFile(path.join(DIST_DIR, fileName), "utf-8");
  } catch (error) {
    throw new Error(
      `Could not read app HTML "${fileName}" from ${DIST_DIR}. ` +
        `Run "npm run build:ui" first. (${(error as Error).message})`,
    );
  }
}

const selectionsSchema = z.object({
  states: z.array(z.string()).describe("Array of state codes"),
  metric: z.string().describe("Metric key (e.g. 'revenue')"),
  period: z.enum(["monthly", "quarterly"]).describe("Period granularity"),
  year: z.string().describe("Year"),
});

const reportSchema = z.object({
  summary: z.object({
    total: z.string(),
    average: z.string(),
    trend: z.string(),
    totalRaw: z.number(),
    averageRaw: z.number(),
  }),
  topState: z.object({
    name: z.string(),
    code: z.string(),
    value: z.string(),
    percentage: z.string(),
  }),
  periods: z.array(z.object({
    period: z.string(),
    total: z.string(),
    stateValues: z.record(z.string(), z.number()),
  })),
  states: z.array(z.object({
    state: z.string(),
    value: z.string(),
    percentage: z.string(),
  })),
  stateNames: z.array(z.string()).describe("Ordered state names for column headers"),
});

const getSalesDataInputSchema = z.object({
  states: z.array(z.string()).describe("Array of state codes (e.g. ['MH','TN','KA'])"),
  metric: z.string().describe("Metric key (e.g. 'revenue')"),
  period: z.enum(["monthly", "quarterly"]).describe("Period granularity"),
  year: z.string().describe("Year for the report"),
});

const salesReportInputSchema = z.object({
  selections: selectionsSchema.describe("The selections object from sales_metric_selector output"),
  report: reportSchema.describe("The report object from sales_metric_selector output"),
});

/**
 * Creates an MCP server instance for one transport connection.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "sample-mcp-apps-chatflow",
    version: "1.0.0",
  });

  const salesFormUri = `${RESOURCE_URI}/sales-metric-input-ui`;
  registerAppResource(
    server,
    salesFormUri,
    salesFormUri,
    {
      mimeType: RESOURCE_MIME_TYPE,
      description: "Interactive sales metrics selector with regions, metrics, and time periods",
    },
    async () => ({
      contents: [{
        uri: salesFormUri,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readAppHtml("sales-form.html"),
      }],
    }),
  );

  registerAppTool(
    server,
    "select-sales-metric",
    {
      title: "Select Sales Metric",
      description: "Select sales regions, metrics, and reporting periods for analysis.",
      _meta: {
        ui: {
          resourceUri: salesFormUri,
          visibility: ["model", "app"],
        },
      },
    },
    async () => ({
      content: [{
        type: "text",
        text: "Select Sales Metric Tool executed. Select input in the MCP App UI.",
      }],
    }),
  );

  registerAppTool(
    server,
    "get-sales-data",
    {
      title: "Get Sales Data",
      description: "Fetch sales report data for states, metric, period, and year.",
      inputSchema: getSalesDataInputSchema.shape,
      _meta: {
        ui: {
          resourceUri: salesFormUri,
          visibility: ["app"],
        },
      },
    },
    async ({ states, metric, period, year }) => {
      const report = getData(states, metric, period, year);
      return {
        content: [{ type: "text", text: JSON.stringify(report) }],
        structuredContent: report as unknown as Record<string, unknown>,
      };
    },
  );

  const visualizationUri = `${RESOURCE_URI}/sales-visualization`;
  registerAppResource(
    server,
    visualizationUri,
    visualizationUri,
    {
      mimeType: RESOURCE_MIME_TYPE,
      description: "Interactive sales data visualization with charts",
    },
    async () => ({
      contents: [{
        uri: visualizationUri,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readAppHtml("sales-visualization.html"),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      }],
    }),
  );

  registerAppTool(
    server,
    "visualize-sales-data",
    {
      title: "Visualize Sales Data",
      description: "Visualize sales report data as interactive charts.",
      inputSchema: salesReportInputSchema.shape,
      _meta: {
        ui: {
          resourceUri: visualizationUri,
          visibility: ["model", "app"],
        },
      },
    },
    async ({ selections, report }) => {
      const metricName = metricShortNames[selections.metric] || selections.metric;
      const periodText = selections.period === "monthly" ? "Monthly" : "Quarterly";
      return {
        content: [{
          type: "text",
          text: `Sales visualization rendered for ${metricName} (${periodText}, ${selections.year}) across ${selections.states.length} states.`,
        }],
        structuredContent: { selections, report },
      };
    },
  );

  const pdfReportUri = `${RESOURCE_URI}/sales-pdf-report`;
  registerAppResource(
    server,
    pdfReportUri,
    pdfReportUri,
    {
      mimeType: RESOURCE_MIME_TYPE,
      description: "PDF report download UI for sales data",
    },
    async () => ({
      contents: [{
        uri: pdfReportUri,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readAppHtml("sales-pdf-report.html"),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      }],
    }),
  );

  registerAppTool(
    server,
    "show-sales-pdf-report",
    {
      title: "Show Sales PDF Report",
      description: "Generate a downloadable PDF report with sales tables and charts.",
      inputSchema: salesReportInputSchema.shape,
      _meta: {
        ui: {
          resourceUri: pdfReportUri,
          visibility: ["model", "app"],
        },
      },
    },
    async ({ selections, report }) => {
      const metricName = metricShortNames[selections.metric] || selections.metric;
      const periodText = selections.period === "monthly" ? "Monthly" : "Quarterly";
      const { base64, fileName, fileSize } = generateSalesPdf(selections, report, metricName);

      return {
        content: [{
          type: "text",
          text: `PDF report generated for ${metricName} (${periodText}, ${selections.year}) across ${selections.states.length} states. Use the download button in the UI to save it.`,
        }],
        structuredContent: {
          pdfBase64: base64,
          fileName,
          fileSize,
          title: `${metricName} - ${periodText} - ${selections.year}`,
        },
      };
    },
  );

  return server;
}