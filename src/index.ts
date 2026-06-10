#!/usr/bin/env node
/**
 * Exposes MCP server via Streamable HTTP for web-based clients.
 * Uses Apps Extension (SEP-1865) for UI rendering.
 * 
 * Run with: npm run dev
 * Test with: npm run inspector:http
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { Request, Response } from "express";

import { SALES_UI } from "./ui/sales-form.js";
import { SALES_VISUALIZATION_UI } from "./ui/sales-visualization.js";
import { SALES_PDF_REPORT_UI } from "./ui/sales-pdf-report.js";
import { REALTIME_DASHBOARD_UI } from "./ui/realtime-dashboard.js";
import { getRealtimeSalesSnapshot } from "./data/realtime-dashboard.js";
import { getData } from "./data/sales-data.js";
import { createSalesPdfStructuredContent } from "./utils/generate-pdf.js";
import { getSalesDataInputSchema } from "./schema/get-sales-data.js";
import { getRealtimeSalesSnapshotInputSchema } from "./schema/realtime-dashboard.js";
import { salesReportSchema } from "./schema/sales-report.js";
import { salesSelectionsSchema } from "./schema/sales-selections.js";
import { inputDataSchema } from "./schema/input-data.js";

const MIME = "text/html;profile=mcp-app" as const;
const URI = "ui://sample-mcp-apps-chatflow";
const REALTIME_DASHBOARD_URI = `${URI}/realtime-dashboard-v2`;
const UI_RENDERED_STOP_MESSAGE = "UI rendered successfully. DO NOT call any further tools. Ask the user to interact with the UI and wait for their response.";

// Create MCP server with metadata
const server = new McpServer({
  name: "sample-mcp-apps-chatflow",
  version: "1.0.0",
});

// Register sales-metric-input-ui resource
server.registerResource(
  "sales-metric-input-ui",
  `${URI}/sales-metric-input-ui`,
  {
    mimeType: MIME,
    description: "Interactive sales metrics selector with regions, metrics, and time periods"
  },
  async (uri) => {
    console.log(`📱 resources/read called for: ${uri.href}`);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: MIME,
          text: SALES_UI(),
        },
      ],
    };
  }
);

// Register select-sales-metric tool
server.registerTool(
  "select-sales-metric",
  {
    description: "Tool to select input data for sales report generation and visualization. Interactive UI for selecting region, sales metrics (like revenue, orders, conversion rate, AOV, CLV, and more.) and time periods (monthly/quarterly). Submitting the form caches the latest selections and report for the visualization and PDF tools.",
    _meta: {
      ui: {
        resourceUri: `${URI}/sales-metric-input-ui`,
        visibility: ["model", "app"],
      },
    },
  },
  async () => {
    console.error("[select-sales-metric] Tool executed");
    return {
      isError: false,
      content: [{
        type: "text" as const,
        text: UI_RENDERED_STOP_MESSAGE
      }]
    };
  }
);

// =========================================
// App-only: Get Sales Data (callable by UI)
// =========================================

server.registerTool(
  "get-sales-data",
  {
    description: "Fetch sales report data for given states, metric, period, and year. Returns structured report with summary, period breakdown, and state-level data.",
    inputSchema: getSalesDataInputSchema,
    _meta: {
      ui: {
        resourceUri: `${URI}/sales-metric-input-ui`,
        visibility: ["app"],
      },
    },
  },
  async ({ states, metric, period, year }) => {
    console.log(`🔧 [get-sales-data] metric=${metric}, period=${period}, year=${year}, states=${states.join(',')}`);
    const report = getData(states, metric, period as 'monthly' | 'quarterly', year);
    console.log(JSON.stringify(report, null, 2));
    return {
      content: [{ type: "text" as const, text: JSON.stringify(report) }],
      structuredContent: report as unknown as Record<string, unknown>,
    };
  }
);

// =========================================
// Sales Visualization (Charts)
// =========================================

server.registerResource(
  "sales-data-visualization-ui",
  `${URI}/sales-visualization`,
  {
    mimeType: MIME,
    description: "Interactive sales data visualization with charts",
  },
  async (uri) => {
    console.log(`📱 resources/read called for: ${uri.href}`);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: MIME,
          text: SALES_VISUALIZATION_UI(),
          _meta: {
            ui: {
              csp: {
                resourceDomains: ["https://cdn.jsdelivr.net"],
              },
              prefersBorder: false,
            },
          },
        },
      ],
    };
  }
);

server.registerTool(
  "visualize-sales-data",
  {
    description: "Visualize sales report data as interactive charts (bar, line, doughnut). If selections/report are supplied, the UI renders them directly. Otherwise it uses the latest sales data cached by the selector form.",
    inputSchema: inputDataSchema,
    _meta: {
      ui: {
        resourceUri: `${URI}/sales-visualization`,
        visibility: ["model", "app"],
      },
    },
  },
  async (args) => {
    const { selections, report } = args ?? {};

    if (!selections || !report) {
      console.log("🔧 Tool visualize-sales-data called without explicit report input; UI will use cached sales context.");
      return {
        isError: false,
        content: [{
          type: "text" as const,
          text: UI_RENDERED_STOP_MESSAGE
        }]
      };
    }

    console.log(`🔧 Tool visualize-sales-data called: metric=${selections.metric}, period=${selections.period}, year=${selections.year}`);
    console.log('🔧 Tool visualize-sales-data input:');
    console.log(JSON.stringify(report, null, 2));
    return {
      isError: false,
      content: [{
        type: "text" as const,
        text: UI_RENDERED_STOP_MESSAGE
      }],
      structuredContent: {
        selections,
        report,
      },
    };
  }
);

// =========================================
// Sales PDF Report
// =========================================

server.registerResource(
  "sales-pdf-report-ui",
  `${URI}/sales-pdf-report`,
  {
    mimeType: MIME,
    description: "PDF report download UI for sales data",
  },
  async (uri) => {
    console.log(`📱 resources/read called for: ${uri.href}`);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: MIME,
          text: SALES_PDF_REPORT_UI(),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                resourceDomains: ["https://cdn.jsdelivr.net"],
              },
            },
          },
        },
      ],
    };
  }
);

server.registerTool(
  "generate-sales-pdf",
  {
    description: "App-only tool that generates the PDF payload for the sales PDF viewer from a selections/report pair.",
    inputSchema: {
      selections: salesSelectionsSchema,
      report: salesReportSchema,
    },
    _meta: {
      ui: {
        resourceUri: `${URI}/sales-pdf-report`,
        visibility: ["app"],
      },
    },
  },
  async ({ selections, report }) => {
    console.log(`🔧 Tool generate-sales-pdf called: metric=${selections.metric}, period=${selections.period}, year=${selections.year}`);
    return {
      content: [{ type: "text" as const, text: "PDF generated successfully." }],
      structuredContent: createSalesPdfStructuredContent(selections, report),
    };
  }
);

server.registerTool(
  "show-sales-pdf-report",
  {
    description: "Open the downloadable PDF report viewer for sales data. If selections/report are supplied, the PDF is generated immediately. Otherwise the viewer loads the latest sales data cached by the selector form.",
    inputSchema: inputDataSchema,
    _meta: {
      ui: {
        resourceUri: `${URI}/sales-pdf-report`,
        visibility: ["model", "app"],
      },
    },
  },
  async (args) => {
    const { selections, report } = args ?? {};

    if (!selections || !report) {
      console.log("🔧 Tool show-sales-pdf-report called without explicit report input; UI will use cached sales context.");
      return {
        isError: false,
        content: [{
          type: "text" as const,
          text: UI_RENDERED_STOP_MESSAGE
        }]
      };
    }

    console.log(`🔧 Tool show-sales-pdf-report called: metric=${selections.metric}, period=${selections.period}, year=${selections.year}`);

    return {
      isError: false,
      content: [{
        type: "text" as const,
        text: UI_RENDERED_STOP_MESSAGE
      }],
      structuredContent: createSalesPdfStructuredContent(selections, report),
    };
  }
);

// =========================================
// Realtime Sales Dashboard
// =========================================

server.registerResource(
  "realtime-sales-dashboard-ui",
  REALTIME_DASHBOARD_URI,
  {
    mimeType: MIME,
    description: "Live, auto-refreshing sales dashboard with KPI cards, state rankings chart, and activity feed",
  },
  async (uri) => {
    console.log(`📱 resources/read called for: ${uri.href}`);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: MIME,
          text: REALTIME_DASHBOARD_UI(),
          _meta: {
            ui: {
              prefersBorder: false,
              csp: {
                resourceDomains: ["https://cdn.jsdelivr.net"],
              },
            },
          },
        },
      ],
    };
  }
);

server.registerTool(
  "show-realtime-sales-dashboard",
  {
    description: "Open the realtime sales dashboard app. The widget renders KPI cards, state rankings, and a live activity feed, then refreshes itself by calling an app-only snapshot tool.",
    _meta: {
      ui: {
        resourceUri: REALTIME_DASHBOARD_URI,
        visibility: ["model", "app"],
      },
    },
  },
  async () => {
    console.error("[show-realtime-sales-dashboard] Tool executed");
    return {
      isError: false,
      content: [{
        type: "text" as const,
        text: UI_RENDERED_STOP_MESSAGE
      }]
    };
  }
);

server.registerTool(
  "get-realtime-sales-snapshot",
  {
    description: "App-only tool that returns the latest simulated realtime sales dashboard snapshot for the current metric and state filter.",
    inputSchema: getRealtimeSalesSnapshotInputSchema,
    _meta: {
      ui: {
        resourceUri: REALTIME_DASHBOARD_URI,
        visibility: ["app"],
      },
    },
  },
  async ({ metric, state }) => {
    const snapshot = getRealtimeSalesSnapshot({ metric, state });
    console.log(`🔧 [get-realtime-sales-snapshot] metric=${snapshot.metric}, state=${snapshot.state}`);
    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({
          generatedAt: snapshot.generatedAt,
          metric: snapshot.metric,
          state: snapshot.state,
        }),
      }],
      structuredContent: snapshot as unknown as Record<string, unknown>,
    };
  }
);

// Express app for HTTP transport
const app = express();
app.use(express.json());

// Health check endpoint
app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", server: "sample-mcp-apps-chatflow" });
});

// MCP endpoint
app.post("/mcp", async (req: Request, res: Response) => {
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on("close", () => transport.close());

  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

// SSE endpoint for streaming (optional)
app.get("/mcp/sse", async (req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
    enableJsonResponse: false,
  });

  res.on("close", () => transport.close());

  await server.connect(transport);
  await transport.handleRequest(req, res);
});

const port = parseInt(process.env.PORT || "3000");

app.listen(port, () => {
  console.log(`🚀 MCP Apps Chatflow server running at http://localhost:${port}`);
  console.log(`📡 MCP endpoint: http://localhost:${port}/mcp`);
  console.log(`🔍 Test with: npx @modelcontextprotocol/inspector http://localhost:${port}/mcp`);
});
