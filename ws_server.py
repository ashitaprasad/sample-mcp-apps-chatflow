#!/usr/bin/env python3
"""
Realtime Sales Dashboard — WebSocket Push Server

A lightweight Python WebSocket server that replaces the MCP tool-call polling
pattern. It pushes simulated sales-dashboard snapshots to every connected
MCP App iframe over ws://localhost:8765/ws.

Run:
    pip install websockets
    python ws_server.py
"""

import asyncio
import json
import math
import random
import time
from datetime import datetime, timezone
from dataclasses import dataclass, field

try:
    import websockets
    from websockets.asyncio.server import serve
except ImportError:
    print("ERROR: 'websockets' package is required.")
    print("Install it with:  pip install websockets>=15.0")
    raise SystemExit(1)

# ---------------------------------------------------------------------------
# Constants ported from TypeScript data layer
# ---------------------------------------------------------------------------

INDIAN_STATES = [
    {"name": "Maharashtra", "code": "MH", "region": "West"},
    {"name": "Tamil Nadu", "code": "TN", "region": "South"},
    {"name": "Karnataka", "code": "KA", "region": "South"},
    {"name": "Gujarat", "code": "GJ", "region": "West"},
    {"name": "Telangana", "code": "TS", "region": "South"},
    {"name": "Rajasthan", "code": "RJ", "region": "North"},
    {"name": "Andhra Pradesh", "code": "AP", "region": "South"},
    {"name": "Kerala", "code": "KL", "region": "South"},
    {"name": "Delhi", "code": "DL", "region": "North"},
    {"name": "Madhya Pradesh", "code": "MP", "region": "Central"},
    {"name": "Punjab", "code": "PB", "region": "North"},
    {"name": "Haryana", "code": "HR", "region": "North"},
    {"name": "Odisha", "code": "OD", "region": "East"},
    {"name": "Chhattisgarh", "code": "CG", "region": "Central"},
]

METRIC_CONFIG = {
    "revenue":       {"unit": "",           "prefix": "₹", "multiplier": 100_000},
    "orders":        {"unit": " orders",    "prefix": "",  "multiplier": 1_000},
    "aov":           {"unit": "",           "prefix": "₹", "multiplier": 2_000},
    "conversion":    {"unit": "%",          "prefix": "",  "multiplier": 3},
    "clv":           {"unit": "",           "prefix": "₹", "multiplier": 50_000},
    "growth":        {"unit": "%",          "prefix": "",  "multiplier": 5},
    "returns":       {"unit": "%",          "prefix": "",  "multiplier": 2},
    "cart_value":    {"unit": "",           "prefix": "₹", "multiplier": 3_000},
    "new_customers": {"unit": " customers", "prefix": "",  "multiplier": 500},
    "repeat_rate":   {"unit": "%",          "prefix": "",  "multiplier": 25},
}

METRIC_SHORT_NAMES = {
    "revenue": "Revenue",
    "orders": "Orders",
    "aov": "AOV",
    "conversion": "Conversion Rate",
    "clv": "CLV",
    "growth": "Growth Rate",
    "returns": "Return Rate",
    "cart_value": "Cart Value",
    "new_customers": "New Customers",
    "repeat_rate": "Repeat Rate",
}

KPI_METRICS = ["revenue", "orders", "conversion", "aov", "new_customers"]

AVERAGE_METRICS = {"aov", "cart_value", "clv", "conversion", "growth", "repeat_rate"}

DASHBOARD_METRICS = {k for k in METRIC_CONFIG if k != "returns"}

STATE_MULTIPLIERS = {
    "MH": 1.8, "DL": 1.5, "KA": 1.4, "TN": 1.3, "GJ": 1.2,
    "TS": 1.1, "AP": 1.0, "KL": 0.95, "RJ": 0.9, "PB": 0.85,
    "HR": 0.8, "MP": 0.75, "OD": 0.65, "CG": 0.6,
}

STATE_CITIES = {
    "MH": ["Mumbai", "Pune", "Nagpur", "Thane"],
    "DL": ["Delhi", "Noida", "Gurugram"],
    "KA": ["Bengaluru", "Mysuru", "Hubballi"],
    "TN": ["Chennai", "Coimbatore", "Madurai"],
    "GJ": ["Ahmedabad", "Surat", "Vadodara"],
    "TS": ["Hyderabad", "Warangal", "Nizamabad"],
    "AP": ["Visakhapatnam", "Vijayawada", "Guntur"],
    "KL": ["Kochi", "Thiruvananthapuram", "Kozhikode"],
    "RJ": ["Jaipur", "Jodhpur", "Udaipur"],
    "PB": ["Ludhiana", "Amritsar", "Chandigarh"],
    "HR": ["Faridabad", "Gurugram", "Ambala"],
    "MP": ["Indore", "Bhopal", "Gwalior"],
    "OD": ["Bhubaneswar", "Cuttack", "Rourkela"],
    "CG": ["Raipur", "Bilaspur", "Durg"],
}

ACTIVITY_TYPES = [
    {"type": "order",      "label": "New Order",    "amount_mode": "base"},
    {"type": "conversion", "label": "Converted",    "amount_mode": "none"},
    {"type": "high-value", "label": "High Value",   "amount_mode": "high"},
    {"type": "customer",   "label": "New Customer", "amount_mode": "none"},
]

SNAPSHOT_INTERVAL = 1.8          # seconds between pushes
MAX_ACTIVITY_ITEMS = 28

ALL_STATES = "ALL"

# ---------------------------------------------------------------------------
# Simulation state (shared across all clients)
# ---------------------------------------------------------------------------

def _build_initial_table():
    """Build initial per-state metric values — mirrors buildInitialMetricTable()."""
    table = {}
    for state in INDIAN_STATES:
        mult = STATE_MULTIPLIERS.get(state["code"], 1)
        table[state["code"]] = {
            metric: cfg["multiplier"] * mult * (0.82 + random.random() * 0.36)
            for metric, cfg in METRIC_CONFIG.items()
        }
    return table


state_metric_values = _build_initial_table()
activity_feed: list[dict] = []
activity_counter = 0
last_advanced_at = time.time() - SNAPSHOT_INTERVAL


def _get_volatility(metric: str) -> float:
    return {
        "revenue": 0.014,
        "orders": 0.018,
        "new_customers": 0.018,
        "conversion": 0.01,
        "returns": 0.01,
        "repeat_rate": 0.01,
        "aov": 0.012,
        "cart_value": 0.012,
        "clv": 0.012,
    }.get(metric, 0.013)


def _get_metric_floor(metric: str, state_code: str) -> float:
    base = METRIC_CONFIG.get(metric, {}).get("multiplier", 1)
    mult = STATE_MULTIPLIERS.get(state_code, 1)
    return base * mult * 0.35


def _nudge_state_values():
    for state in INDIAN_STATES:
        code = state["code"]
        for metric, value in list(state_metric_values[code].items()):
            base_val = METRIC_CONFIG.get(metric, {}).get("multiplier", 1) * STATE_MULTIPLIERS.get(code, 1)
            
            # Calculate deviation from the baseline to pull values back
            deviation = (base_val - value) / base_val
            drift = deviation * 0.05
            
            # Symmetrical random walk with drift towards baseline
            delta = (random.random() - 0.5 + drift) * _get_volatility(metric) * 2
            next_val = value * (1 + delta)
            
            # Keep values strictly bounded within realistic floors and ceilings
            floor = base_val * 0.35
            ceiling = base_val * 2.5
            state_metric_values[code][metric] = max(floor, min(ceiling, next_val))


def _create_activity_event(occurred_at: datetime) -> dict:
    global activity_counter
    state = random.choice(INDIAN_STATES)
    city_list = STATE_CITIES.get(state["code"], [state["name"]])
    city = random.choice(city_list)
    activity = random.choice(ACTIVITY_TYPES)
    aov = state_metric_values.get(state["code"], {}).get(
        "aov", METRIC_CONFIG["aov"]["multiplier"]
    )

    amount_text = None
    if activity["amount_mode"] != "none":
        base_amount = aov * (0.65 + random.random() * 2.6)
        rupee = "₹"
        if activity["amount_mode"] == "high":
            amount_text = f"{rupee}{round(base_amount * 3.8):,}"
        else:
            amount_text = f"{rupee}{round(base_amount):,}"

    activity_counter += 1
    return {
        "id": f"activity-{activity_counter}",
        "type": activity["type"],
        "label": activity["label"],
        "stateCode": state["code"],
        "stateName": state["name"],
        "city": city,
        "amountText": amount_text,
        "occurredAt": occurred_at.isoformat(),
    }


def _advance_simulation():
    global last_advanced_at
    now = time.time()

    if not activity_feed:
        for i in range(12):
            _nudge_state_values()
            ts = datetime.fromtimestamp(now - i * 3.5, tz=timezone.utc)
            activity_feed.insert(0, _create_activity_event(ts))
        last_advanced_at = now
        return

    elapsed = now - last_advanced_at
    steps = min(4, int(elapsed / SNAPSHOT_INTERVAL))
    if steps < 1:
        return

    for step in range(steps):
        _nudge_state_values()
        ts = datetime.fromtimestamp(
            now - (steps - step - 1) * 0.3, tz=timezone.utc
        )
        activity_feed.insert(0, _create_activity_event(ts))
        if random.random() > 0.45:
            ts2 = datetime.fromtimestamp(
                now - (steps - step - 1) * 0.3 + 0.12, tz=timezone.utc
            )
            activity_feed.insert(0, _create_activity_event(ts2))

    del activity_feed[MAX_ACTIVITY_ITEMS:]
    last_advanced_at = now


# ---------------------------------------------------------------------------
# Snapshot builder
# ---------------------------------------------------------------------------

def _format_metric_value(metric: str, value: float, compact: bool) -> str:
    fmt = METRIC_CONFIG.get(metric, {"prefix": "", "unit": ""})
    if fmt["unit"] == "%":
        decimals = 1 if compact else 2
        return f"{value:.{decimals}f}%"
    if compact:
        if value >= 1e7:
            return f"{fmt['prefix']}{value / 1e7:.1f}Cr{fmt['unit']}"
        if value >= 1e5:
            return f"{fmt['prefix']}{value / 1e5:.1f}L{fmt['unit']}"
        if value >= 1e3:
            return f"{fmt['prefix']}{value / 1e3:.1f}K{fmt['unit']}"
    return f"{fmt['prefix']}{round(value):,}{fmt['unit']}"


def _aggregate_metric(metric: str, state: str) -> float:
    if state != ALL_STATES:
        return state_metric_values.get(state, {}).get(metric, 0)
    values = [
        state_metric_values.get(s["code"], {}).get(metric, 0)
        for s in INDIAN_STATES
    ]
    if metric in AVERAGE_METRICS:
        return sum(values) / len(values) if values else 0
    return sum(values)


def _normalise_metric(metric: str | None) -> str:
    if metric and metric in DASHBOARD_METRICS:
        return metric
    return "revenue"


def _normalise_state(state: str | None) -> str:
    if state == ALL_STATES:
        return ALL_STATES
    if state and any(s["code"] == state for s in INDIAN_STATES):
        return state
    return ALL_STATES


def build_snapshot(metric: str | None = None, state: str | None = None) -> dict:
    """Advance the simulation and build a full dashboard snapshot."""
    _advance_simulation()

    metric = _normalise_metric(metric)
    state = _normalise_state(state)
    state_label = ALL_STATES
    if state == ALL_STATES:
        state_label = "All India"
    else:
        match = next((s for s in INDIAN_STATES if s["code"] == state), None)
        state_label = match["name"] if match else "All India"

    kpis = []
    for kpi_metric in KPI_METRICS:
        raw = _aggregate_metric(kpi_metric, state)
        kpis.append({
            "metric": kpi_metric,
            "label": METRIC_SHORT_NAMES.get(kpi_metric, kpi_metric),
            "valueRaw": raw,
            "valueFormatted": _format_metric_value(kpi_metric, raw, True),
        })

    rankings = sorted(
        [
            {
                "code": s["code"],
                "name": s["name"],
                "valueRaw": state_metric_values.get(s["code"], {}).get(metric, 0),
                "valueFormatted": _format_metric_value(
                    metric,
                    state_metric_values.get(s["code"], {}).get(metric, 0),
                    False,
                ),
            }
            for s in INDIAN_STATES
        ],
        key=lambda x: x["valueRaw"],
        reverse=True,
    )

    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "metric": metric,
        "metricLabel": METRIC_SHORT_NAMES.get(metric, metric),
        "state": state,
        "stateLabel": state_label,
        "kpis": kpis,
        "stateRankings": rankings,
        "activity": activity_feed[:MAX_ACTIVITY_ITEMS],
    }


# ---------------------------------------------------------------------------
# WebSocket handler
# ---------------------------------------------------------------------------

@dataclass
class ClientState:
    metric: str = "revenue"
    state: str = "ALL"
    paused: bool = False


async def handler(websocket):
    """Handle a single WebSocket client connection."""
    client = ClientState()
    remote = websocket.remote_address
    print(f"✅ Client connected: {remote}")

    try:
        # Start push loop as a background task
        push_task = asyncio.create_task(_push_loop(websocket, client))

        async for raw_message in websocket:
            try:
                msg = json.loads(raw_message)
            except json.JSONDecodeError:
                continue

            msg_type = msg.get("type", "")

            if msg_type == "filter":
                new_metric = msg.get("metric")
                new_state = msg.get("state")
                if new_metric:
                    client.metric = _normalise_metric(new_metric)
                if new_state is not None:
                    client.state = _normalise_state(new_state)
                print(f"🔄 Filter update from {remote}: metric={client.metric}, state={client.state}")
                # Send immediate snapshot on filter change
                if not client.paused:
                    snapshot = build_snapshot(client.metric, client.state)
                    await websocket.send(json.dumps(snapshot))

            elif msg_type == "pause":
                client.paused = True
                print(f"⏸️  Client paused: {remote}")

            elif msg_type == "resume":
                client.paused = False
                print(f"▶️  Client resumed: {remote}")
                # Send immediate snapshot on resume
                snapshot = build_snapshot(client.metric, client.state)
                await websocket.send(json.dumps(snapshot))

    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        push_task.cancel()
        print(f"❌ Client disconnected: {remote}")


async def _push_loop(websocket, client: ClientState):
    """Periodically push snapshots to a connected client."""
    try:
        while True:
            if not client.paused:
                snapshot = build_snapshot(client.metric, client.state)
                await websocket.send(json.dumps(snapshot))
            await asyncio.sleep(SNAPSHOT_INTERVAL)
    except asyncio.CancelledError:
        pass


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

async def main():
    host = "localhost"
    port = 8765
    print(f"🚀 WebSocket server starting on ws://{host}:{port}")
    print(f"📡 Dashboard clients connect to: ws://{host}:{port}")
    print(f"⏱️  Push interval: {SNAPSHOT_INTERVAL}s")
    print()

    async with serve(handler, host, port) as server:
        print(f"✅ Server listening on ws://{host}:{port}")
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
