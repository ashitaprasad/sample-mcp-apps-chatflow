# Debug Skill: Isolate UI Runtime Failures Quickly

Use this workflow when a UI renders static HTML but interactive behavior never starts.

## Goal

Find the first failing execution boundary, prove it with the cheapest discriminating check, then make the smallest fix and validate it immediately.

## Case Study: Realtime Dashboard

### Symptom

- The realtime dashboard rendered its layout, but the clock stayed at `--:--:--`.
- KPI cards showed `Waiting for data`.
- The header stayed on `Connecting to live snapshot tool...`.

### Why Those Signals Matter

Those symptoms meant the issue was probably not just missing backend data.

- If the backend tool were failing but the page script were running, the clock would still update.
- A frozen clock means the initialization script likely never completed.
- That shifts the search from transport/data logic to browser runtime failure.

## Debug Workflow

### 1. Start From the Controlling Path

Trace the feature from the tool entrypoint to the UI file that owns the behavior.

For this bug, that path was:

- `show-realtime-sales-dashboard`
- `get-realtime-sales-snapshot`
- `src/ui/realtime-dashboard.ts`

### 2. Form One Falsifiable Hypothesis

Hypothesis:

The dashboard was not stuck because the snapshot tool was broken. It was stuck because the embedded UI script failed before `initialize()` ran.

### 3. Pick the Cheapest Discriminating Check

Use the smallest check that can falsify the hypothesis.

For this case:

- Directly call the snapshot MCP tool to see if it returns valid `structuredContent`.
- Reproduce the page standalone in a browser to see whether the script throws before host integration matters.

This separated backend correctness from frontend runtime correctness quickly.

## What I Checked

### Backend Probe

I called `get-realtime-sales-snapshot` directly through the MCP endpoint.

Result:

- The server was healthy.
- The tool returned valid `structuredContent` with `kpis`, `stateRankings`, and `activity`.

Conclusion:

- The backend data path was not the root cause.

### Browser Reproduction

I generated the dashboard HTML from `REALTIME_DASHBOARD_UI()` and opened it as a standalone page.

Result:

- The same frozen UI reproduced outside the chat host.
- The page reported `SyntaxError: Unexpected string`.

Conclusion:

- The bug was in the generated inline script, not in the MCP bridge or server tool.

## Root Cause

The state chip button HTML in `src/ui/realtime-dashboard.ts` was emitted with invalid nested quoting inside the inline script.

Broken pattern:

```js
return '<button class="state-chip' + active + '" onclick="toggleChartState('' + state.code + '')">' + state.name + '</button>';
```

That malformed string caused the browser to stop parsing the script, so:

- `initialize()` never ran
- the clock never updated
- refresh polling never started
- the dashboard stayed in its initial placeholder state

## Fix Strategy

Do not patch around the symptom. Fix the emitted JavaScript so it cannot break on nested quotes.

Applied fix:

```js
return `<button class="state-chip${active}" onclick="toggleChartState('${state.code}')">${state.name}</button>`;
```

Using an emitted JavaScript template literal removed the quote-escaping failure mode.

## Validation Pattern

Validate immediately after the first substantive edit.

### Focused Validation

- Regenerate the standalone HTML.
- Reload it in the browser.
- Confirm there are no page errors.
- Confirm the clock updates.
- Confirm the page reaches the expected fallback state instead of freezing.

Observed result:

- No page syntax errors.
- The clock started updating.
- The UI initialized correctly.
- In standalone mode it degraded cleanly to `Live data unavailable: Snapshot payload missing expected data`, which is expected without the host tool bridge.

### Repo Validation

- Run `npm run build`.

Observed result:

- Build passed.

## Reusable Skill

When a UI looks rendered but feels dead, assume the script may not be running at all.

Use this sequence:

1. Identify one signal that proves initialization did or did not run.
2. Verify the backend/tool path independently.
3. Reproduce the UI outside the host if possible.
4. Capture the first browser runtime error.
5. Fix the smallest emitting code that generates invalid runtime script.
6. Validate behavior immediately before widening scope.

## Heuristic To Keep

If a page shows placeholders and even local-only behaviors such as clocks, timers, or button state never change, prioritize script parse/runtime failure over data-fetch failure.