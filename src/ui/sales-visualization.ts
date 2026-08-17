/**
 * Visualize Sales Data — interactive Chart.js dashboard for a sales report.
 *
 * Receives `{ selections, report }` from the `visualize-sales-data` tool call.
 */
import { App } from "@modelcontextprotocol/ext-apps";
import { Chart, registerables, type ChartTypeRegistry } from "chart.js";

import { indianStates } from "../data/indian-states.js";
import { metricShortNames } from "../data/metric-names.js";
import { metricConfig } from "../data/sales-data.js";
import { CHART_COLORS } from "./chart-colors.js";
import { connectToHost } from "./host-context.js";
import type {
  SalesReport,
  SalesReportPayload,
  SalesSelections,
} from "./report-types.js";
import "./styles/base.css";
import "./styles/sales-visualization.css";

Chart.register(...registerables);

const log = {
  info: console.log.bind(console, "[sales-visualization]"),
  error: console.error.bind(console, "[sales-visualization]"),
};

type PeriodChartType = "bar" | "line";

const STATE_CODE_TO_NAME: Record<string, string> = Object.fromEntries(
  indianStates.map((s) => [s.code, s.name]),
);

// DOM references
const reportSubtitle = document.getElementById("reportSubtitle") as HTMLElement;
const periodChartTitle = document.getElementById(
  "periodChartTitle",
) as HTMLElement;
const periodCanvas = document.getElementById("periodChart") as HTMLCanvasElement;
const donutCanvas = document.getElementById("stateDonut") as HTMLCanvasElement;
const stateBarCanvas = document.getElementById("stateBar") as HTMLCanvasElement;

const state: {
  report: SalesReport | null;
  selections: SalesSelections | null;
  periodChartType: PeriodChartType;
  charts: { period: Chart | null; donut: Chart | null; stateBar: Chart | null };
} = {
  report: null,
  selections: null,
  periodChartType: "bar",
  charts: { period: null, donut: null, stateBar: null },
};

const app = new App({ name: "sales-visualization", version: "1.0.0" });
app.onerror = log.error;

function parseNumericValue(value: unknown): number {
  if (typeof value === "number") return value;
  // Strip currency symbols, commas, % signs and trailing words (" orders" etc.)
  return parseFloat(String(value).replace(/[^0-9.-]/g, "")) || 0;
}

function formatValue(value: unknown): string {
  const fmt = state.selections ? metricConfig[state.selections.metric] : undefined;
  const num = parseNumericValue(value);
  return `${fmt?.prefix ?? ""}${num.toLocaleString()}${fmt?.unit ?? ""}`;
}

function metricLabel(): string {
  const metric = state.selections?.metric ?? "";
  return metricShortNames[metric] || metric;
}

/** Reads chart colours from the CSS variables so host theming is respected. */
function getChartColors() {
  const style = getComputedStyle(document.documentElement);
  const textColor = style.getPropertyValue("--text").trim() || "#cccccc";
  const gridColor = style.getPropertyValue("--border").trim() || "#3c3c3c";
  return {
    textColor,
    gridColor,
    bgColors: CHART_COLORS.map((c) => `${c}99`),
    borderColors: CHART_COLORS,
  };
}

function renderPeriodChart(type: PeriodChartType): void {
  const report = state.report;
  if (!report) return;

  state.charts.period?.destroy();

  const colors = getChartColors();
  const labels = report.periods.map((p) => p.period.split(" ")[0]);
  const stateKeys = Object.keys(report.periods[0]?.stateValues ?? {});

  const datasets: Chart["data"]["datasets"] = stateKeys.map((key, idx) => ({
    label: STATE_CODE_TO_NAME[key] || key,
    data: report.periods.map((p) => parseNumericValue(p.stateValues?.[key] ?? 0)),
    backgroundColor: colors.bgColors[idx % colors.bgColors.length],
    borderColor: colors.borderColors[idx % colors.borderColors.length],
    borderWidth: 1,
    stack: "states",
    type: type as keyof ChartTypeRegistry,
    fill: false,
    tension: 0.3,
    pointRadius: type === "line" ? 3 : 0,
    order: 2,
  }));

  // Total line overlay across periods
  datasets.push({
    label: "Total",
    data: report.periods.map((p) => parseNumericValue(p.total)),
    backgroundColor: "transparent",
    borderColor: "#8B5CF6",
    borderWidth: 2,
    stack: "",
    type: "line",
    fill: false,
    tension: 0.3,
    pointRadius: 4,
    order: 1,
  });

  state.charts.period = new Chart(periodCanvas, {
    type,
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          display: true,
          position: "bottom",
          labels: {
            color: colors.textColor,
            font: { size: 9 },
            boxWidth: 10,
            padding: 6,
          },
        },
        tooltip: {
          backgroundColor: "rgba(30,30,30,0.95)",
          titleColor: "#fff",
          bodyColor: "#ccc",
          padding: 8,
          cornerRadius: 4,
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${formatValue(ctx.parsed.y)}`,
          },
        },
      },
      scales: {
        x: {
          stacked: type === "bar",
          grid: { color: colors.gridColor },
          ticks: { color: colors.textColor, font: { size: 9 } },
        },
        y: {
          stacked: type === "bar",
          grid: { color: colors.gridColor },
          ticks: {
            color: colors.textColor,
            font: { size: 9 },
            callback: (val) => formatValue(val),
          },
          beginAtZero: true,
        },
      },
    },
  });
}

function renderStateDonut(): void {
  const report = state.report;
  if (!report) return;

  state.charts.donut?.destroy();

  const colors = getChartColors();
  const labels = report.states.map((s) => s.state);
  const values = report.states.map((s) => parseFloat(s.percentage));

  state.charts.donut = new Chart(donutCanvas, {
    type: "doughnut",
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors.bgColors.slice(0, values.length),
          borderColor: colors.borderColors.slice(0, values.length),
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "55%",
      plugins: {
        legend: {
          position: "right",
          labels: {
            color: colors.textColor,
            font: { size: 9 },
            boxWidth: 10,
            padding: 6,
          },
        },
        tooltip: {
          backgroundColor: "rgba(30,30,30,0.95)",
          callbacks: {
            label: (ctx) => `${ctx.label}: ${ctx.parsed}%`,
          },
        },
      },
    },
  });
}

function renderStateBar(): void {
  const report = state.report;
  if (!report) return;

  state.charts.stateBar?.destroy();

  const colors = getChartColors();
  const labels = report.states.map((s) => s.state);
  const values = report.states.map((s) => parseNumericValue(s.value));

  state.charts.stateBar = new Chart(stateBarCanvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: metricLabel(),
          data: values,
          backgroundColor: colors.bgColors.slice(0, values.length),
          borderColor: colors.borderColors.slice(0, values.length),
          borderWidth: 1,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "rgba(30,30,30,0.95)",
          callbacks: {
            label: (ctx) => formatValue(ctx.parsed.x),
          },
        },
      },
      scales: {
        x: {
          grid: { color: colors.gridColor },
          ticks: {
            color: colors.textColor,
            font: { size: 9 },
            callback: (val) => formatValue(val),
          },
          beginAtZero: true,
        },
        y: {
          grid: { display: false },
          ticks: { color: colors.textColor, font: { size: 9 } },
        },
      },
    },
  });
}

function renderDashboard(): void {
  const { report, selections } = state;
  if (!report || !selections) return;

  const periodText = selections.period === "monthly" ? "Monthly" : "Quarterly";

  reportSubtitle.textContent = [
    metricLabel(),
    periodText,
    selections.year,
    selections.states.join(", "),
  ].join(" · ");

  (document.getElementById("totalValue") as HTMLElement).textContent =
    report.summary.total;
  (document.getElementById("avgValue") as HTMLElement).textContent =
    report.summary.average;
  (document.getElementById("trendValue") as HTMLElement).textContent =
    report.summary.trend;

  const trendDir = document.getElementById("trendDir") as HTMLElement;
  const increasing = report.summary.trend.includes("↑");
  trendDir.textContent = increasing ? "Increasing" : "Decreasing";
  trendDir.className = `card-trend ${increasing ? "up" : "down"}`;

  (document.getElementById("topStateValue") as HTMLElement).textContent =
    report.topState.value;
  (document.getElementById("topStateName") as HTMLElement).textContent =
    report.topState.name;

  periodChartTitle.textContent = `${periodText} ${metricLabel()} Breakdown`;

  renderPeriodChart(state.periodChartType);
  renderStateDonut();
  renderStateBar();
}

/** Redraws every chart, e.g. after the host changes theme. */
function redrawCharts(): void {
  if (state.report) renderDashboard();
}

function acceptPayload(payload: SalesReportPayload | undefined): void {
  if (!payload?.report) return;
  state.report = payload.report;
  state.selections = payload.selections ?? null;
  renderDashboard();
  log.info("Rendered report for", state.selections?.metric);
}

// --- Event wiring -----------------------------------------------------------

for (const btn of document.querySelectorAll<HTMLElement>(".toggle-btn")) {
  btn.addEventListener("click", () => {
    const type = btn.dataset.type as PeriodChartType;
    state.periodChartType = type;
    for (const other of document.querySelectorAll<HTMLElement>(".toggle-btn")) {
      other.classList.toggle("active", other.dataset.type === type);
    }
    if (state.report) renderPeriodChart(type);
  });
}

app.ontoolinput = (params) => {
  acceptPayload(params?.arguments as SalesReportPayload | undefined);
};

app.ontoolresult = (params) => {
  acceptPayload(params?.structuredContent as SalesReportPayload | undefined);
};

// --- Startup ----------------------------------------------------------------

connectToHost(app, { onRestyle: redrawCharts }).catch((error) => {
  log.error("Host connection failed:", error);
  reportSubtitle.textContent = "No host connection";
});
