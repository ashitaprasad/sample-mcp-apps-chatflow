/**
 * Select Sales Metric — interactive selector for Indian states, sales metrics
 * and time periods.
 *
 * Fetches report data through the app-only `get-sales-data` tool and pushes the
 * result into the conversation via `ui/update-model-context`.
 */
import { App } from "@modelcontextprotocol/ext-apps";

import { indianStates, topStates } from "../data/indian-states.js";
import { metricDisplayNames } from "../data/metric-names.js";
import { connectToHost } from "./host-context.js";
import type { SalesReport, SalesSelections } from "./report-types.js";
import "./styles/base.css";
import "./styles/sales-form.css";

const log = {
  info: console.log.bind(console, "[sales-form]"),
  error: console.error.bind(console, "[sales-form]"),
};

// DOM references
const metricSelect = document.getElementById("metricSelect") as HTMLSelectElement;
const yearSelect = document.getElementById("yearSelect") as HTMLSelectElement;
const stateSearch = document.getElementById("stateSearch") as HTMLInputElement;
const statesGrid = document.getElementById("statesGrid") as HTMLDivElement;
const selectedCountEl = document.getElementById("selectedCount") as HTMLElement;
const generateBtn = document.getElementById("generateBtn") as HTMLButtonElement;
const statusBar = document.getElementById("statusBar") as HTMLElement;

const state = {
  selected: new Set<string>(),
  period: "monthly" as "monthly" | "quarterly",
  metric: "revenue",
  year: "2025",
  search: "",
};

const app = new App({ name: "india-sales-metrics", version: "1.0.0" });
app.onerror = log.error;

function setStatus(message: string, type: "" | "success" | "error" = ""): void {
  statusBar.textContent = message;
  statusBar.className = "status-bar" + (type ? ` ${type}` : "");
}

function populateMetrics(): void {
  metricSelect.replaceChildren(
    ...Object.entries(metricDisplayNames).map(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    }),
  );
  metricSelect.value = state.metric;
}

function updateCount(): void {
  selectedCountEl.textContent = String(state.selected.size);
  generateBtn.disabled = state.selected.size === 0;

  if (state.selected.size === 0) {
    setStatus("Select states to continue");
  } else {
    setStatus('Ready - Click "Submit" to fetch data & add it to chat context');
  }
}

function renderStates(): void {
  const search = state.search;
  const filtered = indianStates.filter(
    (s) =>
      search === "" ||
      s.name.toLowerCase().includes(search) ||
      s.code.toLowerCase().includes(search),
  );

  if (filtered.length === 0) {
    statesGrid.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML =
      '<div class="empty-icon">🔍</div><div class="empty-text">No states found</div>';
    statesGrid.appendChild(empty);
    updateCount();
    return;
  }

  statesGrid.replaceChildren(
    ...filtered.map((s) => {
      const card = document.createElement("div");
      card.className =
        "state-card" + (state.selected.has(s.code) ? " selected" : "");
      card.dataset.code = s.code;

      const check = document.createElement("div");
      check.className = "state-check";
      check.textContent = "✓";

      const info = document.createElement("div");
      info.className = "state-info";

      const name = document.createElement("div");
      name.className = "state-name";
      name.textContent = s.name;

      const code = document.createElement("div");
      code.className = "state-code";
      code.textContent = `${s.code} • ${s.region}`;

      info.append(name, code);
      card.append(check, info);
      return card;
    }),
  );

  updateCount();
}

function toggleState(code: string): void {
  if (state.selected.has(code)) {
    state.selected.delete(code);
  } else {
    state.selected.add(code);
  }
  renderStates();
}

function updatePeriodButtons(): void {
  for (const btn of document.querySelectorAll<HTMLElement>(".toggle-btn")) {
    btn.classList.toggle("active", btn.dataset.period === state.period);
  }
}

/**
 * Renders the selection and report as text for the model.
 *
 * `ui/update-model-context` negotiates each content modality separately — a host
 * may accept `text` but not `structuredContent` — so the payload must carry a
 * readable text block, not just structured data. The trailing JSON block lets
 * the model pass the exact report on to `visualize-sales-data` /
 * `show-sales-pdf-report` even on hosts that drop `structuredContent`.
 */
function buildContextText(
  selections: SalesSelections,
  report: SalesReport | null,
): string {
  const stateLabel = (code: string) => {
    const match = indianStates.find((s) => s.code === code);
    return match ? `${match.name} (${code})` : code;
  };

  const lines = [
    "Sales metric selection from the Select Sales Metric app:",
    "",
    `- Metric: ${metricDisplayNames[selections.metric] ?? selections.metric}`,
    `- Period: ${selections.period === "monthly" ? "Monthly" : "Quarterly"}`,
    `- Year: ${selections.year}`,
    `- States (${selections.states.length}): ${selections.states.map(stateLabel).join(", ")}`,
  ];

  if (report) {
    lines.push(
      "",
      "Report summary:",
      `- Total: ${report.summary.total}`,
      `- Average: ${report.summary.average}`,
      `- Trend: ${report.summary.trend}`,
      `- Top state: ${report.topState.name} — ${report.topState.value} (${report.topState.percentage}%)`,
      "",
      "Per-period totals:",
      ...report.periods.map((p) => `- ${p.period}: ${p.total}`),
      "",
      "Per-state totals:",
      ...report.states.map((s) => `- ${s.state}: ${s.value} (${s.percentage}%)`),
      "",
      "Full payload for the visualization and PDF tools:",
      "```json",
      JSON.stringify({ selections, report }),
      "```",
    );
  } else {
    lines.push("", "No report data was returned for this selection.");
  }

  return lines.join("\n");
}

async function fetchData(): Promise<void> {
  if (state.selected.size === 0) {
    setStatus("⚠️ Please select at least one state", "error");
    return;
  }

  setStatus("📊 Fetching data...");
  generateBtn.disabled = true;

  const selectedStateNames = Array.from(state.selected)
    .map((code) => indianStates.find((s) => s.code === code))
    .filter((s): s is (typeof indianStates)[number] => Boolean(s))
    .sort((a, b) => a.name.localeCompare(b.name));

  const selections: SalesSelections = {
    metric: state.metric,
    period: state.period,
    year: state.year,
    states: Array.from(state.selected),
    selectedStateNames,
  };

  let report: SalesReport | null = null;
  try {
    const result = await app.callServerTool({
      name: "get-sales-data",
      arguments: {
        states: selections.states,
        metric: selections.metric,
        period: selections.period,
        year: selections.year,
      },
    });
    report = (result.structuredContent as SalesReport | undefined) ?? null;
    if (!report) {
      log.error("get-sales-data returned no structuredContent:", result);
    }
    setStatus("✅ Data fetched successfully...");
  } catch (error) {
    log.error("Failed to fetch sales data:", error);
    setStatus(`❌ Error fetching data: ${(error as Error).message}`, "error");
    generateBtn.disabled = false;
    return;
  }

  setStatus("{} Updating context...");
  try {
    const accepted = app.getHostCapabilities()?.updateModelContext;
    if (!accepted) {
      log.error("Host does not advertise ui/update-model-context support");
    }

    await app.updateModelContext({
      // Text first: the modality hosts are most likely to accept.
      content: [{ type: "text", text: buildContextText(selections, report) }],
      structuredContent: { selections, report },
    });
    setStatus("✅ Added to chat context.", "success");
    log.info("Model context updated", { accepted });
  } catch (error) {
    log.error("Failed to update model context:", error);
    setStatus(`❌ Error: ${(error as Error).message}`, "error");
    setTimeout(updateCount, 3000);
  } finally {
    generateBtn.disabled = false;
  }
}

// --- Event wiring -----------------------------------------------------------

statesGrid.addEventListener("click", (event) => {
  const card = (event.target as HTMLElement).closest<HTMLElement>(".state-card");
  if (card?.dataset.code) {
    toggleState(card.dataset.code);
  }
});

document.getElementById("selectAllBtn")!.addEventListener("click", () => {
  state.selected = new Set(indianStates.map((s) => s.code));
  renderStates();
});

document.getElementById("clearBtn")!.addEventListener("click", () => {
  state.selected.clear();
  renderStates();
});

document.getElementById("selectTopBtn")!.addEventListener("click", () => {
  state.selected = new Set(topStates);
  renderStates();
});

document.getElementById("resetBtn")!.addEventListener("click", () => {
  state.selected.clear();
  state.metric = "revenue";
  state.period = "monthly";
  state.year = "2025";
  state.search = "";
  metricSelect.value = "revenue";
  yearSelect.value = "2025";
  stateSearch.value = "";
  updatePeriodButtons();
  renderStates();
});

generateBtn.addEventListener("click", () => {
  void fetchData();
});

stateSearch.addEventListener("input", () => {
  state.search = stateSearch.value.toLowerCase();
  renderStates();
});

metricSelect.addEventListener("change", () => {
  state.metric = metricSelect.value;
});

yearSelect.addEventListener("change", () => {
  state.year = yearSelect.value;
});

for (const btn of document.querySelectorAll<HTMLElement>(".toggle-btn")) {
  btn.addEventListener("click", () => {
    state.period = btn.dataset.period as "monthly" | "quarterly";
    updatePeriodButtons();
  });
}

// --- Startup ----------------------------------------------------------------

// Render immediately so the app is usable even if there is no host.
populateMetrics();
renderStates();

setStatus("Connecting...");
connectToHost(app, { rootEl: document.body })
  .then(() => updateCount())
  .catch((error) => {
    log.error("Host connection failed:", error);
    setStatus("Standalone mode");
  });
