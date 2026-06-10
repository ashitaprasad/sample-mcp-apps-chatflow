/**
 * Realtime Sales Dashboard UI
 *
 * The widget is render-only. It calls an app-only MCP tool to retrieve
 * simulated live dashboard snapshots and polls that tool on an interval.
 */

import { baseStyles, CHART_COLORS, realtimeDashboardStyles } from '../styles.js';
import { indianStates } from '../data/indian-states.js';
import { metricDisplayNames, metricShortNames } from '../data/metric-names.js';
import { metricConfig } from '../data/sales-data.js';

export function REALTIME_DASHBOARD_UI(): string {
  const dashboardMetricEntries = Object.entries(metricDisplayNames).filter(([value]) => value !== 'returns');
  const dashboardMetricFormatEntries = Object.entries(metricConfig).filter(([metric]) => metric !== 'returns');

  const metricOptions = dashboardMetricEntries
    .map(([value, label]) => `<option value="${value}"${value === 'revenue' ? ' selected' : ''}>${label}</option>`)
    .join('\n        ');

  const stateOptions = [
    '<option value="ALL" selected>All India</option>',
    ...indianStates.map((state) => `<option value="${state.code}">${state.name}</option>`),
  ].join('\n        ');

  const metricNamesJson = JSON.stringify(Object.fromEntries(dashboardMetricEntries.map(([value]) => [value, metricShortNames[value]])));
  const chartColorsJson = JSON.stringify(CHART_COLORS);
  const metricFormatJson = JSON.stringify(
    Object.fromEntries(
      dashboardMetricFormatEntries.map(([metric, config]) => [metric, { prefix: config.prefix, unit: config.unit }])
    )
  );
  const stateChipJson = JSON.stringify(indianStates.map((state) => ({ code: state.code, name: state.name })));

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Realtime Sales Dashboard</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"><\/script>
  <style>
    ${baseStyles}
    ${realtimeDashboardStyles}
  </style>
</head>
<body>
  <div class="db-header">
    <div class="live-badge">
      <span class="live-dot"></span>
      <span>LIVE</span>
    </div>
    <div class="db-title-group">
      <div class="db-title">Realtime Sales Dashboard</div>
      <div class="db-meta" id="snapshotMeta">Connecting to live snapshot tool...</div>
    </div>
    <div class="db-controls">
      <select id="metricSelect" onchange="onMetricChange(this.value)">
        ${metricOptions}
      </select>
      <select id="stateSelect" onchange="onStateChange(this.value)">
        ${stateOptions}
      </select>
      <button class="db-control-btn" id="pauseBtn" onclick="togglePause()">Pause</button>
      <button class="db-control-btn" onclick="resetDashboard()">Reset</button>
    </div>
    <div class="db-clock" id="clock">--:--:--</div>
  </div>

  <div class="kpi-strip">
    <div class="kpi-card">
      <div class="kpi-label">Revenue</div>
      <div class="kpi-value" id="kv-revenue">-</div>
      <div class="kpi-delta neutral" id="kd-revenue">Waiting for data</div>
      <svg class="sparkline" id="sp-revenue" viewBox="0 0 80 22" preserveAspectRatio="none"></svg>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Orders</div>
      <div class="kpi-value" id="kv-orders">-</div>
      <div class="kpi-delta neutral" id="kd-orders">Waiting for data</div>
      <svg class="sparkline" id="sp-orders" viewBox="0 0 80 22" preserveAspectRatio="none"></svg>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Conversion</div>
      <div class="kpi-value" id="kv-conversion">-</div>
      <div class="kpi-delta neutral" id="kd-conversion">Waiting for data</div>
      <svg class="sparkline" id="sp-conversion" viewBox="0 0 80 22" preserveAspectRatio="none"></svg>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">AOV</div>
      <div class="kpi-value" id="kv-aov">-</div>
      <div class="kpi-delta neutral" id="kd-aov">Waiting for data</div>
      <svg class="sparkline" id="sp-aov" viewBox="0 0 80 22" preserveAspectRatio="none"></svg>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">New Customers</div>
      <div class="kpi-value" id="kv-new_customers">-</div>
      <div class="kpi-delta neutral" id="kd-new_customers">Waiting for data</div>
      <svg class="sparkline" id="sp-new_customers" viewBox="0 0 80 22" preserveAspectRatio="none"></svg>
    </div>
  </div>

  <div class="db-main">
    <div class="db-chart-section">
      <div class="db-chart-toolbar">
        <div class="db-section-title" id="chartTitle">State Rankings | Revenue</div>
        <div class="chip-toolbar">
          <div class="chip-summary" id="chipSummary">Graph states: All states</div>
          <div class="chip-actions">
            <button class="chip-link" onclick="selectAllChartStates()">All</button>
            <button class="chip-link" onclick="selectTopChartStates()">Top 5</button>
          </div>
        </div>
        <div class="state-chip-grid" id="stateChipGrid"></div>
      </div>
      <div class="chart-wrap">
        <canvas id="stateChart"></canvas>
        <div class="chart-empty hidden" id="chartEmptyState">Select at least one state chip to display the graph.</div>
      </div>
    </div>
    <div class="db-feed-section">
      <div class="db-section-title">Live Activity</div>
      <div class="feed" id="activityFeed"></div>
    </div>
  </div>

  <script>
    var CHART_COLORS = ${chartColorsJson};
    var METRIC_NAMES = ${metricNamesJson};
    var METRIC_FORMAT = ${metricFormatJson};
    var STATE_OPTIONS = ${stateChipJson};
    var KPI_METRICS = ['revenue', 'orders', 'conversion', 'aov', 'new_customers'];
    var HISTORY_LENGTH = 20;
    var DEFAULT_CHART_STATES = STATE_OPTIONS.map(function(state) { return state.code; });

    // --- MCP host RPC (kept for ui/initialize handshake) ---
    var pending = new Map();
    var nextId = 1;
    var currentMetric = 'revenue';
    var currentState = 'ALL';
    var selectedChartStates = DEFAULT_CHART_STATES.slice();
    var latestSnapshot = null;
    var previousKpiValues = {};
    var kpiHistory = {};
    var stateChartInstance = null;
    var isPaused = false;

    // --- WebSocket state ---
    var WS_URL = 'ws://localhost:8765';
    var ws = null;
    var wsConnected = false;
    var wsReconnectDelay = 500;    // ms, doubles on each failure, caps at 8s
    var wsReconnectTimer = null;

    KPI_METRICS.forEach(function(metric) {
      kpiHistory[metric] = [];
    });

    // =====================================================================
    // MCP host RPC helpers (kept for ui/initialize handshake)
    // =====================================================================

    function request(method, params, timeoutMs) {
      var id = nextId++;
      return new Promise(function(resolve, reject) {
        var timeoutId = null;

        if (timeoutMs) {
          timeoutId = setTimeout(function() {
            if (!pending.has(id)) {
              return;
            }

            pending.delete(id);
            reject(new Error('Timed out waiting for ' + method));
          }, timeoutMs);
        }

        pending.set(id, {
          resolve: function(result) {
            if (timeoutId) {
              clearTimeout(timeoutId);
            }
            resolve(result);
          },
          reject: function(error) {
            if (timeoutId) {
              clearTimeout(timeoutId);
            }
            reject(error);
          },
        });

        window.parent.postMessage({ jsonrpc: '2.0', id: id, method: method, params: params || {} }, '*');
      });
    }

    function sendNotification(method, params) {
      window.parent.postMessage({ jsonrpc: '2.0', method: method, params: params || {} }, '*');
    }



    window.addEventListener('message', function(event) {
      var message = event.data;
      if (!message || message.jsonrpc !== '2.0') {
        return;
      }

      if (message.id !== undefined && pending.has(message.id)) {
        var handlers = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) {
          handlers.reject(new Error(message.error.message || 'Request failed'));
        } else {
          handlers.resolve(message.result);
        }
      }
    });

    // =====================================================================
    // Rendering helpers (unchanged)
    // =====================================================================

    function setSnapshotMeta(message, isError) {
      var meta = document.getElementById('snapshotMeta');
      meta.textContent = message;
      meta.className = 'db-meta' + (isError ? ' error' : '');
    }

    function formatMetricValue(value, metric, compact) {
      var fmt = METRIC_FORMAT[metric] || { prefix: '', unit: '' };
      if (fmt.unit === '%') {
        return value.toFixed(compact ? 1 : 2) + '%';
      }
      if (compact) {
        if (value >= 10000000) {
          return (fmt.prefix || '') + (value / 10000000).toFixed(1) + 'Cr' + (fmt.unit || '');
        }
        if (value >= 100000) {
          return (fmt.prefix || '') + (value / 100000).toFixed(1) + 'L' + (fmt.unit || '');
        }
        if (value >= 1000) {
          return (fmt.prefix || '') + (value / 1000).toFixed(1) + 'K' + (fmt.unit || '');
        }
      }
      return (fmt.prefix || '') + Math.round(value).toLocaleString('en-IN') + (fmt.unit || '');
    }

    function getChartPalette() {
      var isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      return {
        grid: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)',
        text: isDark ? '#cccccc' : '#333333',
        bg: CHART_COLORS.map(function(color) { return color + 'cc'; }),
        border: CHART_COLORS,
      };
    }

    function formatTime(value) {
      var date = new Date(value);
      return date.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
    }

    function updateClock() {
      document.getElementById('clock').textContent = formatTime(new Date().toISOString());
    }

    function setPauseButtonState() {
      var button = document.getElementById('pauseBtn');
      if (!button) {
        return;
      }

      button.textContent = isPaused ? 'Resume' : 'Pause';
      button.classList.toggle('active', isPaused);
    }

    function renderStateChips() {
      var container = document.getElementById('stateChipGrid');
      var selected = new Set(selectedChartStates);

      container.innerHTML = STATE_OPTIONS.map(function(state) {
        var active = selected.has(state.code) ? ' active' : '';
        return \`<button class="state-chip\${active}" onclick="toggleChartState('\${state.code}')">\${state.name}</button>\`;
      }).join('');

      updateChipSummary();
    }

    function updateChipSummary() {
      var summary = document.getElementById('chipSummary');
      if (selectedChartStates.length === STATE_OPTIONS.length) {
        summary.textContent = 'Graph states: All states';
        return;
      }

      summary.textContent = 'Graph states: ' + selectedChartStates.length + ' selected';
    }

    function getFilteredRankings(snapshot) {
      var allowed = new Set(selectedChartStates);
      return (snapshot.stateRankings || []).filter(function(item) {
        return allowed.has(item.code);
      });
    }

    function updateChartEmptyState(rankings) {
      var empty = document.getElementById('chartEmptyState');
      if (!empty) {
        return;
      }

      empty.classList.toggle('hidden', rankings.length > 0);
    }

    function resetKpiTraces() {
      previousKpiValues = {};
      KPI_METRICS.forEach(function(metric) {
        kpiHistory[metric] = [];
        var sparkline = document.getElementById('sp-' + metric);
        if (sparkline) {
          sparkline.innerHTML = '';
        }
      });
    }

    function drawSparkline(metric, history) {
      var svg = document.getElementById('sp-' + metric);
      if (!svg || history.length < 2) {
        return;
      }

      var min = Math.min.apply(null, history);
      var max = Math.max.apply(null, history);
      var range = (max - min) || 1;
      var width = 80;
      var height = 22;
      var pad = 1.5;

      var points = history.map(function(value, index) {
        var x = pad + (index / (history.length - 1)) * (width - 2 * pad);
        var y = pad + ((1 - (value - min) / range) * (height - 2 * pad));
        return x + ',' + y;
      });

      var isUp = history[history.length - 1] >= history[0];
      var color = isUp ? '#4ec9b0' : '#f44747';
      svg.innerHTML = '<polyline points="' + points.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/>';
    }

    function renderKpis(snapshot) {
      snapshot.kpis.forEach(function(item) {
        var valueEl = document.getElementById('kv-' + item.metric);
        var deltaEl = document.getElementById('kd-' + item.metric);
        if (!valueEl || !deltaEl) {
          return;
        }

        var previous = previousKpiValues[item.metric];
        var history = kpiHistory[item.metric] || [];
        history.push(item.valueRaw);
        if (history.length > HISTORY_LENGTH) {
          history.shift();
        }
        kpiHistory[item.metric] = history;
        previousKpiValues[item.metric] = item.valueRaw;

        valueEl.textContent = item.valueFormatted;

        if (typeof previous !== 'number' || previous === 0) {
          deltaEl.textContent = 'Live baseline';
          deltaEl.className = 'kpi-delta neutral';
        } else {
          var pct = ((item.valueRaw - previous) / previous) * 100;
          var className = pct === 0 ? 'neutral' : (pct > 0 ? 'up' : 'down');
          deltaEl.textContent = (pct > 0 ? '+' : '') + pct.toFixed(2) + '%';
          deltaEl.className = 'kpi-delta ' + className;

          valueEl.classList.remove('flash-up', 'flash-down');
          void valueEl.offsetWidth;
          valueEl.classList.add(pct >= 0 ? 'flash-up' : 'flash-down');
          setTimeout(function() {
            valueEl.classList.remove('flash-up', 'flash-down');
          }, 600);
        }

        drawSparkline(item.metric, history);
      });
    }

    function renderStateChart(snapshot) {
      var rankings = getFilteredRankings(snapshot);
      var palette = getChartPalette();
      var labels = rankings.map(function(item) { return item.code; });
      var values = rankings.map(function(item) { return item.valueRaw; });
      var backgroundColor = rankings.map(function(item, index) {
        if (currentState !== 'ALL' && item.code === currentState) {
          return '#0078d4';
        }
        return palette.bg[index % palette.bg.length];
      });
      var borderColor = rankings.map(function(item, index) {
        if (currentState !== 'ALL' && item.code === currentState) {
          return '#0078d4';
        }
        return palette.border[index % palette.border.length];
      });

      document.getElementById('chartTitle').textContent = 'State Rankings | ' + (snapshot.metricLabel || METRIC_NAMES[currentMetric] || currentMetric);
      updateChartEmptyState(rankings);

      if (stateChartInstance) {
        stateChartInstance.data.labels = labels;
        stateChartInstance.data.datasets[0].label = snapshot.metricLabel || METRIC_NAMES[currentMetric] || currentMetric;
        stateChartInstance.data.datasets[0].data = values;
        stateChartInstance.data.datasets[0].backgroundColor = backgroundColor;
        stateChartInstance.data.datasets[0].borderColor = borderColor;
        stateChartInstance.update('none');
        return;
      }

      var ctx = document.getElementById('stateChart').getContext('2d');
      stateChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: labels,
          datasets: [{
            label: snapshot.metricLabel || METRIC_NAMES[currentMetric] || currentMetric,
            data: values,
            backgroundColor: backgroundColor,
            borderColor: borderColor,
            borderWidth: 1,
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: 'rgba(20,20,20,0.95)',
              callbacks: {
                title: function(context) {
                  var ranking = rankings[context[0].dataIndex] || null;
                  return ranking ? ranking.name + ' (' + ranking.code + ')' : context[0].label;
                },
                label: function(context) {
                  return formatMetricValue(context.parsed.x, currentMetric, false);
                }
              }
            }
          },
          scales: {
            x: {
              grid: { color: palette.grid },
              ticks: {
                color: palette.text,
                font: { size: 9 },
                callback: function(value) { return formatMetricValue(Number(value), currentMetric, true); }
              },
              beginAtZero: true,
            },
            y: {
              grid: { display: false },
              ticks: { color: palette.text, font: { size: 9 } }
            }
          }
        }
      });
    }

    function renderActivityFeed(snapshot) {
      var feed = document.getElementById('activityFeed');
      if (!snapshot.activity || snapshot.activity.length === 0) {
        feed.innerHTML = '<div class="feed-item"><div class="feed-time">Waiting for simulated activity...</div></div>';
        return;
      }

      feed.innerHTML = snapshot.activity.map(function(item) {
        var amount = item.amountText ? '<span class="feed-amount">' + item.amountText + '</span>' : '';
        return '<div class="feed-item">' +
          '<div class="feed-row">' +
            '<span class="feed-badge ' + item.type + '">' + item.label + '</span>' +
            '<span class="feed-city">' + item.city + '</span>' +
            amount +
          '</div>' +
          '<div class="feed-time">' + formatTime(item.occurredAt) + ' | ' + item.stateName + '</div>' +
        '</div>';
      }).join('');
    }

    function notifySizeChanged() {
      requestAnimationFrame(function() {
        sendNotification('ui/notifications/size-changed', {
          width: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
          height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
        });
      });
    }

    function renderSnapshot(snapshot) {
      latestSnapshot = snapshot;
      setSnapshotMeta((isPaused ? 'Paused | ' : '') + 'Last sync ' + formatTime(snapshot.generatedAt) + ' | KPI focus: ' + snapshot.stateLabel, false);
      renderKpis(snapshot);
      renderStateChart(snapshot);
      renderActivityFeed(snapshot);
      notifySizeChanged();
    }

    // =====================================================================
    // WebSocket connection
    // =====================================================================

    function wsSend(msg) {
      if (ws && wsConnected) {
        ws.send(JSON.stringify(msg));
      }
    }

    function connectWebSocket() {
      if (ws) {
        try { ws.close(); } catch (_) {}
        ws = null;
      }

      setSnapshotMeta('Connecting to WebSocket server...', false);

      try {
        ws = new WebSocket(WS_URL);
      } catch (e) {
        scheduleWsReconnect();
        return;
      }

      ws.onopen = function() {
        wsConnected = true;
        wsReconnectDelay = 500;
        setSnapshotMeta('WebSocket connected — streaming live data', false);

        // Send current filter state
        wsSend({ type: 'filter', metric: currentMetric, state: currentState });

        // Sync pause state
        if (isPaused) {
          wsSend({ type: 'pause' });
        }
      };

      ws.onmessage = function(event) {
        try {
          var snapshot = JSON.parse(event.data);
          if (snapshot && Array.isArray(snapshot.kpis) && Array.isArray(snapshot.stateRankings)) {
            renderSnapshot(snapshot);
          }
        } catch (_) {
          // ignore malformed messages
        }
      };

      ws.onclose = function() {
        wsConnected = false;
        if (!isPaused) {
          setSnapshotMeta('WebSocket disconnected — reconnecting...', true);
        }
        scheduleWsReconnect();
      };

      ws.onerror = function() {
        // onclose will fire after onerror, so reconnect is handled there
        wsConnected = false;
      };
    }

    function scheduleWsReconnect() {
      if (wsReconnectTimer) {
        return;
      }

      wsReconnectTimer = setTimeout(function() {
        wsReconnectTimer = null;
        connectWebSocket();
        wsReconnectDelay = Math.min(wsReconnectDelay * 2, 8000);
      }, wsReconnectDelay);
    }

    // =====================================================================
    // User interactions
    // =====================================================================

    function onMetricChange(value) {
      currentMetric = value;
      resetKpiTraces();
      document.getElementById('chartTitle').textContent = 'State Rankings | ' + (METRIC_NAMES[value] || value);
      wsSend({ type: 'filter', metric: currentMetric, state: currentState });
    }

    function onStateChange(value) {
      currentState = value;
      resetKpiTraces();
      wsSend({ type: 'filter', metric: currentMetric, state: currentState });
    }

    function toggleChartState(code) {
      if (selectedChartStates.indexOf(code) >= 0) {
        if (selectedChartStates.length === 1) {
          return;
        }
        selectedChartStates = selectedChartStates.filter(function(item) {
          return item !== code;
        });
      } else {
        selectedChartStates = selectedChartStates.concat(code);
      }

      renderStateChips();
      if (latestSnapshot) {
        renderStateChart(latestSnapshot);
        notifySizeChanged();
      }
    }

    function selectAllChartStates() {
      selectedChartStates = DEFAULT_CHART_STATES.slice();
      renderStateChips();
      if (latestSnapshot) {
        renderStateChart(latestSnapshot);
        notifySizeChanged();
      }
    }

    function selectTopChartStates() {
      var source = latestSnapshot && latestSnapshot.stateRankings && latestSnapshot.stateRankings.length > 0
        ? latestSnapshot.stateRankings
        : STATE_OPTIONS;
      selectedChartStates = source.slice(0, 5).map(function(item) { return item.code; });
      renderStateChips();
      if (latestSnapshot) {
        renderStateChart(latestSnapshot);
        notifySizeChanged();
      }
    }

    function togglePause() {
      isPaused = !isPaused;
      setPauseButtonState();
      wsSend({ type: isPaused ? 'pause' : 'resume' });

      if (isPaused) {
        setSnapshotMeta('Paused | Live updates stopped', false);
        return;
      }

      if (latestSnapshot) {
        setSnapshotMeta('Resuming live updates...', false);
      }
    }

    function resetDashboard() {
      currentMetric = 'revenue';
      currentState = 'ALL';
      selectedChartStates = DEFAULT_CHART_STATES.slice();
      isPaused = false;
      latestSnapshot = null;
      document.getElementById('metricSelect').value = 'revenue';
      document.getElementById('stateSelect').value = 'ALL';
      setPauseButtonState();
      renderStateChips();
      resetKpiTraces();
      document.getElementById('chartTitle').textContent = 'State Rankings | Revenue';
      setSnapshotMeta('Resetting dashboard...', false);
      updateChartEmptyState(selectedChartStates);
      wsSend({ type: 'resume' });
      wsSend({ type: 'filter', metric: 'revenue', state: 'ALL' });
    }

    // =====================================================================
    // Initialization
    // =====================================================================

    async function initialize() {
      // MCP host handshake (still needed for iframe integration)
      try {
        await request('ui/initialize', {
          protocolVersion: '2025-11-21',
          capabilities: {},
          clientInfo: { name: 'realtime-dashboard', version: '2.0.0' }
        }, 3000);
        sendNotification('ui/notifications/initialized', {});
      } catch (_) {
        // continue so inspector-hosted cases can still work
      }

      renderStateChips();
      setPauseButtonState();
      updateClock();
      setInterval(updateClock, 1000);

      // Primary path: connect to WebSocket server
      connectWebSocket();
    }

    initialize();
  <\/script>
</body>
</html>`;
}
