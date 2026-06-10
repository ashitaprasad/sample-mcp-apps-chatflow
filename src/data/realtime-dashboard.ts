import { indianStates } from "./indian-states.js";
import { metricShortNames } from "./metric-names.js";
import { metricConfig } from "./sales-data.js";

const KPI_METRICS = ["revenue", "orders", "conversion", "aov", "new_customers"] as const;
const ALL_STATES = "ALL" as const;
const SNAPSHOT_INTERVAL_MS = 1800;
const MAX_ACTIVITY_ITEMS = 28;

const AVERAGE_METRICS = new Set([
  "aov",
  "cart_value",
  "clv",
  "conversion",
  "growth",
  "repeat_rate",
]);

const DASHBOARD_METRICS = new Set(
  Object.keys(metricConfig).filter((metric) => metric !== "returns")
);

const STATE_MULTIPLIERS: Record<string, number> = {
  MH: 1.8,
  DL: 1.5,
  KA: 1.4,
  TN: 1.3,
  GJ: 1.2,
  TS: 1.1,
  AP: 1.0,
  KL: 0.95,
  RJ: 0.9,
  PB: 0.85,
  HR: 0.8,
  MP: 0.75,
  OD: 0.65,
  CG: 0.6,
};

const STATE_CITIES: Record<string, string[]> = {
  MH: ["Mumbai", "Pune", "Nagpur", "Thane"],
  DL: ["Delhi", "Noida", "Gurugram"],
  KA: ["Bengaluru", "Mysuru", "Hubballi"],
  TN: ["Chennai", "Coimbatore", "Madurai"],
  GJ: ["Ahmedabad", "Surat", "Vadodara"],
  TS: ["Hyderabad", "Warangal", "Nizamabad"],
  AP: ["Visakhapatnam", "Vijayawada", "Guntur"],
  KL: ["Kochi", "Thiruvananthapuram", "Kozhikode"],
  RJ: ["Jaipur", "Jodhpur", "Udaipur"],
  PB: ["Ludhiana", "Amritsar", "Chandigarh"],
  HR: ["Faridabad", "Gurugram", "Ambala"],
  MP: ["Indore", "Bhopal", "Gwalior"],
  OD: ["Bhubaneswar", "Cuttack", "Rourkela"],
  CG: ["Raipur", "Bilaspur", "Durg"],
};

const ACTIVITY_TYPES = [
  { type: "order", label: "New Order", amountMode: "base" },
  { type: "conversion", label: "Converted", amountMode: "none" },
  { type: "high-value", label: "High Value", amountMode: "high" },
  { type: "customer", label: "New Customer", amountMode: "none" },
] as const;

type MetricKey = keyof typeof metricConfig;
type KpiMetricKey = (typeof KPI_METRICS)[number];

export interface RealtimeDashboardKpi {
  metric: KpiMetricKey;
  label: string;
  valueRaw: number;
  valueFormatted: string;
}

export interface RealtimeDashboardRanking {
  code: string;
  name: string;
  valueRaw: number;
  valueFormatted: string;
}

export interface RealtimeDashboardActivity {
  id: string;
  type: string;
  label: string;
  stateCode: string;
  stateName: string;
  city: string;
  amountText: string | null;
  occurredAt: string;
}

export interface RealtimeDashboardSnapshot {
  generatedAt: string;
  metric: string;
  metricLabel: string;
  state: string;
  stateLabel: string;
  kpis: RealtimeDashboardKpi[];
  stateRankings: RealtimeDashboardRanking[];
  activity: RealtimeDashboardActivity[];
}

type MetricStateTable = Record<string, Record<string, number>>;

const stateMetricValues: MetricStateTable = buildInitialMetricTable();
const activityFeed: RealtimeDashboardActivity[] = [];
let activityCounter = 0;
let lastAdvancedAt = Date.now() - SNAPSHOT_INTERVAL_MS;

export function getRealtimeSalesSnapshot(input?: {
  metric?: string;
  state?: string;
}): RealtimeDashboardSnapshot {
  advanceSimulation();

  const metric = normaliseMetric(input?.metric);
  const state = normaliseState(input?.state);
  const stateLabel =
    state === ALL_STATES
      ? "All India"
      : indianStates.find((item) => item.code === state)?.name ?? "All India";

  return {
    generatedAt: new Date().toISOString(),
    metric,
    metricLabel: metricShortNames[metric] ?? metric,
    state,
    stateLabel,
    kpis: KPI_METRICS.map((kpiMetric) => {
      const valueRaw = aggregateMetric(kpiMetric, state);
      return {
        metric: kpiMetric,
        label: metricShortNames[kpiMetric] ?? kpiMetric,
        valueRaw,
        valueFormatted: formatMetricValue(kpiMetric, valueRaw, true),
      };
    }),
    stateRankings: indianStates
      .map((item) => {
        const valueRaw = stateMetricValues[item.code]?.[metric] ?? 0;
        return {
          code: item.code,
          name: item.name,
          valueRaw,
          valueFormatted: formatMetricValue(metric, valueRaw, false),
        };
      })
      .sort((left, right) => right.valueRaw - left.valueRaw),
    activity: activityFeed.slice(0, MAX_ACTIVITY_ITEMS),
  };
}

function buildInitialMetricTable(): MetricStateTable {
  return Object.fromEntries(
    indianStates.map((item) => {
      const multiplier = STATE_MULTIPLIERS[item.code] ?? 1;
      const values = Object.fromEntries(
        Object.entries(metricConfig).map(([metric, config]) => [
          metric,
          config.multiplier * multiplier * (0.82 + Math.random() * 0.36),
        ])
      );

      return [item.code, values];
    })
  );
}

function advanceSimulation(): void {
  const now = Date.now();

  if (activityFeed.length === 0) {
    for (let index = 0; index < 12; index += 1) {
      nudgeStateValues();
      activityFeed.unshift(createActivityEvent(new Date(now - index * 3500)));
    }
    lastAdvancedAt = now;
    return;
  }

  const elapsed = now - lastAdvancedAt;
  const steps = Math.min(4, Math.floor(elapsed / SNAPSHOT_INTERVAL_MS));

  if (steps < 1) {
    return;
  }

  for (let step = 0; step < steps; step += 1) {
    nudgeStateValues();
    activityFeed.unshift(createActivityEvent(new Date(now - (steps - step - 1) * 300)));

    if (Math.random() > 0.45) {
      activityFeed.unshift(createActivityEvent(new Date(now - (steps - step - 1) * 300 + 120)));
    }
  }

  activityFeed.length = Math.min(activityFeed.length, MAX_ACTIVITY_ITEMS);
  lastAdvancedAt = now;
}

function nudgeStateValues(): void {
  for (const item of indianStates) {
    for (const [metric, value] of Object.entries(stateMetricValues[item.code])) {
      const delta = (Math.random() - 0.47) * getVolatility(metric as MetricKey);
      const nextValue = value * (1 + delta);
      const floor = getMetricFloor(metric as MetricKey, item.code);
      stateMetricValues[item.code][metric] = Math.max(floor, nextValue);
    }
  }
}

function createActivityEvent(occurredAt: Date): RealtimeDashboardActivity {
  const state = indianStates[Math.floor(Math.random() * indianStates.length)];
  const cityList = STATE_CITIES[state.code] ?? [state.name];
  const city = cityList[Math.floor(Math.random() * cityList.length)];
  const activity = ACTIVITY_TYPES[Math.floor(Math.random() * ACTIVITY_TYPES.length)];
  const aov = stateMetricValues[state.code]?.aov ?? metricConfig.aov.multiplier;

  let amountText: string | null = null;
  if (activity.amountMode !== "none") {
    const baseAmount = aov * (0.65 + Math.random() * 2.6);
    const rupee = String.fromCharCode(0x20b9);
    if (activity.amountMode === "high") {
      amountText = `${rupee}${Math.round(baseAmount * 3.8).toLocaleString("en-IN")}`;
    } else {
      amountText = `${rupee}${Math.round(baseAmount).toLocaleString("en-IN")}`;
    }
  }

  activityCounter += 1;

  return {
    id: `activity-${activityCounter}`,
    type: activity.type,
    label: activity.label,
    stateCode: state.code,
    stateName: state.name,
    city,
    amountText,
    occurredAt: occurredAt.toISOString(),
  };
}

function aggregateMetric(metric: MetricKey, state: string): number {
  if (state !== ALL_STATES) {
    return stateMetricValues[state]?.[metric] ?? 0;
  }

  const values = indianStates.map((item) => stateMetricValues[item.code]?.[metric] ?? 0);
  if (AVERAGE_METRICS.has(metric)) {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  return values.reduce((sum, value) => sum + value, 0);
}

function normaliseMetric(metric?: string): MetricKey {
  if (metric && DASHBOARD_METRICS.has(metric)) {
    return metric as MetricKey;
  }

  return "revenue";
}

function normaliseState(state?: string): string {
  if (state === ALL_STATES) {
    return ALL_STATES;
  }

  if (state && indianStates.some((item) => item.code === state)) {
    return state;
  }

  return ALL_STATES;
}

function formatMetricValue(metric: MetricKey, value: number, compact: boolean): string {
  const format = metricConfig[metric] ?? { prefix: "", unit: "" };

  if (format.unit === "%") {
    return `${value.toFixed(compact ? 1 : 2)}%`;
  }

  if (compact) {
    if (value >= 10000000) {
      return `${format.prefix}${(value / 10000000).toFixed(1)}Cr${format.unit}`;
    }
    if (value >= 100000) {
      return `${format.prefix}${(value / 100000).toFixed(1)}L${format.unit}`;
    }
    if (value >= 1000) {
      return `${format.prefix}${(value / 1000).toFixed(1)}K${format.unit}`;
    }
  }

  return `${format.prefix}${Math.round(value).toLocaleString("en-IN")}${format.unit}`;
}

function getMetricFloor(metric: MetricKey, stateCode: string): number {
  const base = metricConfig[metric]?.multiplier ?? 1;
  const multiplier = STATE_MULTIPLIERS[stateCode] ?? 1;
  return base * multiplier * 0.35;
}

function getVolatility(metric: MetricKey): number {
  switch (metric) {
    case "revenue":
      return 0.014;
    case "orders":
    case "new_customers":
      return 0.018;
    case "conversion":
    case "returns":
    case "repeat_rate":
      return 0.01;
    case "aov":
    case "cart_value":
    case "clv":
      return 0.012;
    default:
      return 0.013;
  }
}