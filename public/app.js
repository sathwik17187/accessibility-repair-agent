const form = document.getElementById('crawl-form');
const targetUrlInput = document.getElementById('target-url');
const demoFillBtn = document.getElementById('demo-fill-btn');
const startBtn = document.getElementById('start-btn');
const exportBtn = document.getElementById('export-btn');
const statusBadge = document.getElementById('run-status-badge');

const kpiRoutes = document.getElementById('kpi-routes');
const kpiForms = document.getElementById('kpi-forms');
const kpiElements = document.getElementById('kpi-elements');
const kpiStates = document.getElementById('kpi-states');
const kpiPaths = document.getElementById('kpi-paths');
const kpiDuration = document.getElementById('kpi-duration');

const routeFilterInput = document.getElementById('route-filter');
const routeListEl = document.getElementById('route-list');
const eventLogEl = document.getElementById('event-log');

const inspectorEmpty = document.getElementById('inspector-empty');
const inspectorContent = document.getElementById('inspector-content');
const detailTitle = document.getElementById('detail-title');
const detailUrl = document.getElementById('detail-url');
const detailMeta = document.getElementById('detail-meta');

let currentRoutes = [];
let currentPaths = [];
let currentManifest = null;
let selectedUrl = null;
let activeEventSource = null;

function setBadge(text, variant) {
  statusBadge.textContent = text;
  statusBadge.className = `badge badge-${variant}`;
}

function appendLog(text) {
  const li = document.createElement('li');
  li.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  eventLogEl.appendChild(li);
  eventLogEl.scrollTop = eventLogEl.scrollHeight;
}

function updateKpis(routes, paths, durationMs = null) {
  kpiRoutes.textContent = String(routes.length);
  kpiForms.textContent = String(routes.reduce((s, r) => s + r.forms.length, 0));
  kpiElements.textContent = String(routes.reduce((s, r) => s + r.interactiveElements.length, 0));
  kpiStates.textContent = String(routes.reduce((s, r) => s + r.pageStates.length, 0));
  kpiPaths.textContent = String(paths.length);
  kpiDuration.textContent = durationMs !== null ? `${(durationMs / 1000).toFixed(2)}s` : '…';
}

function renderRouteList() {
  const q = routeFilterInput.value.trim().toLowerCase();
  const filtered = currentRoutes.filter(
    (r) => r.path.toLowerCase().includes(q) || r.title.toLowerCase().includes(q) || r.url.toLowerCase().includes(q)
  );

  routeListEl.innerHTML = '';
  if (filtered.length === 0) {
    routeListEl.innerHTML = '<li class="empty-state">No matching routes discovered yet.</li>';
    return;
  }

  for (const route of filtered) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `route-item ${route.url === selectedUrl ? 'active' : ''}`;
    btn.innerHTML = `
      <div class="route-item-top">
        <span>${escapeHtml(route.path || '/')}</span>
        <span class="badge ${route.error ? 'badge-err' : 'badge-ok'}">${route.error ? 'ERR' : route.statusCode ?? 'OK'}</span>
      </div>
      <div class="route-item-sub">${escapeHtml(route.title)} · depth ${route.depth} · ${route.forms.length} forms · ${route.interactiveElements.length} controls</div>
    `;
    btn.addEventListener('click', () => {
      selectedUrl = route.url;
      renderRouteList();
      renderInspector(route);
    });
    li.appendChild(btn);
    routeListEl.appendChild(li);
  }
}

function renderInspector(route) {
  inspectorEmpty.classList.add('hidden');
  inspectorContent.classList.remove('hidden');

  detailTitle.textContent = route.title;
  detailUrl.textContent = route.url;
  detailUrl.href = route.url;
  detailMeta.textContent = `Depth ${route.depth} · Status ${route.statusCode ?? 'N/A'}`;

  document.getElementById('tab-forms-count').textContent = String(route.forms.length);
  document.getElementById('tab-elements-count').textContent = String(route.interactiveElements.length);
  const routePaths = currentPaths.filter((p) => p.routeUrl === route.url);
  document.getElementById('tab-paths-count').textContent = String(route.pageStates.length + routePaths.length);

  // Screenshot
  const screenshotBox = document.getElementById('screenshot-box');
  if (route.screenshotDataUrl) {
    screenshotBox.innerHTML = `<img src="${route.screenshotDataUrl}" alt="Screenshot of ${escapeHtml(route.title)}" />`;
  } else {
    screenshotBox.textContent = route.error ? `Error: ${route.error}` : 'No screenshot captured';
  }

  // Landmarks
  const landmarksEl = document.getElementById('detail-landmarks');
  landmarksEl.innerHTML = route.landmarks.length
    ? route.landmarks.map((l) => `<li class="chip">&lt;${escapeHtml(l.tag)}&gt; (${escapeHtml(l.role)})</li>`).join('')
    : '<li class="muted">No landmarks detected</li>';

  // Headings
  const headingsEl = document.getElementById('detail-headings');
  headingsEl.innerHTML = route.headings.length
    ? route.headings.map((h) => `<li><strong>H${h.level}</strong>: ${escapeHtml(h.text)}</li>`).join('')
    : '<li class="muted">No headings detected</li>';

  // Links
  document.getElementById('detail-links-summary').textContent =
    `${route.links.internal.length} internal · ${route.links.external.length} external`;
  const linksEl = document.getElementById('detail-links');
  linksEl.innerHTML = route.links.internal.length
    ? route.links.internal.map((u) => `<li><code>${escapeHtml(u)}</code></li>`).join('')
    : '<li class="muted">No internal links</li>';

  // Forms
  const formsEl = document.getElementById('detail-forms');
  if (route.forms.length === 0) {
    formsEl.innerHTML = '<p class="muted">No forms discovered on this route.</p>';
  } else {
    formsEl.innerHTML = route.forms
      .map(
        (f) => `
      <div class="subcard">
        <div><strong>Form</strong> <code>${escapeHtml(f.selector)}</code> · ${escapeHtml(f.method)} ${escapeHtml(f.action || '(same page)')}</div>
        <table>
          <thead><tr><th>Type</th><th>Name / ID</th><th>Label</th><th>Required</th><th>Selector</th></tr></thead>
          <tbody>
            ${f.fields
              .map(
                (field) => `
              <tr>
                <td>${escapeHtml(field.type)}</td>
                <td>${escapeHtml(field.name || field.id || '—')}</td>
                <td>${field.label ? escapeHtml(field.label) : '<span class="badge badge-warn">Missing label</span>'}</td>
                <td>${field.required ? 'Yes' : 'No'}</td>
                <td><code>${escapeHtml(field.selector)}</code></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`
      )
      .join('');
  }

  // Interactive Elements
  const elementsEl = document.getElementById('detail-elements');
  if (route.interactiveElements.length === 0) {
    elementsEl.innerHTML = '<p class="muted">No interactive controls discovered.</p>';
  } else {
    elementsEl.innerHTML = `
      <table>
        <thead><tr><th>Kind</th><th>Accessible Name</th><th>Tag / Role</th><th>Selector</th></tr></thead>
        <tbody>
          ${route.interactiveElements
            .map(
              (el) => `
            <tr>
              <td><span class="chip">${escapeHtml(el.kind)}</span></td>
              <td>${escapeHtml(el.accessibleName)}</td>
              <td><code>${escapeHtml(el.tag)}</code> ${el.role ? `(${escapeHtml(el.role)})` : ''}</td>
              <td><code>${escapeHtml(el.selector)}</code></td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`;
  }

  // States & Paths
  const statesEl = document.getElementById('detail-states');
  statesEl.innerHTML = route.pageStates
    .map(
      (s) => `
      <div class="subcard">
        <strong>${escapeHtml(s.label)}</strong>
        <div class="muted">Trigger: <code>${escapeHtml(s.triggerSelector || 'initial load')}</code> · Revealed dialogs: ${s.revealedDialogs} · New controls: ${s.revealedElements}</div>
      </div>`
    )
    .join('');

  const pathsEl = document.getElementById('detail-paths');
  if (routePaths.length === 0) {
    pathsEl.innerHTML = '<p class="muted">No interaction paths recorded for this route.</p>';
  } else {
    pathsEl.innerHTML = routePaths
      .map(
        (p) => `
        <div class="subcard">
          <div><span class="chip">${escapeHtml(p.type)}</span> <strong>${escapeHtml(p.description)}</strong></div>
          <ol class="simple-list">${p.steps.map((st) => `<li>${escapeHtml(st)}</li>`).join('')}</ol>
        </div>`
      )
      .join('');
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Tab switching
document.querySelectorAll('.tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));

    tabBtn.classList.add('active');
    tabBtn.setAttribute('aria-selected', 'true');
    document.getElementById(`panel-${tabBtn.dataset.tab}`).classList.remove('hidden');
  });
});

demoFillBtn.addEventListener('click', () => {
  targetUrlInput.value = `${window.location.origin}/demo-target`;
});

routeFilterInput.addEventListener('input', renderRouteList);

exportBtn.addEventListener('click', () => {
  if (!currentManifest) return;
  const blob = new Blob([JSON.stringify(currentManifest, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentManifest.runId}-01-crawl-manifest.json`;
  a.click();
  URL.revokeObjectURL(url);
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }

  currentRoutes = [];
  currentPaths = [];
  currentManifest = null;
  selectedUrl = null;
  exportBtn.disabled = true;
  eventLogEl.innerHTML = '';
  inspectorContent.classList.add('hidden');
  inspectorEmpty.classList.remove('hidden');
  renderRouteList();
  updateKpis([], []);

  const payload = {
    targetUrl: targetUrlInput.value.trim(),
    maxDepth: Number(document.getElementById('max-depth').value),
    maxPages: Number(document.getElementById('max-pages').value),
    sameOriginOnly: document.getElementById('same-origin').checked,
    probeInteractiveStates: document.getElementById('probe-states').checked,
    captureScreenshots: document.getElementById('capture-screenshots').checked,
  };

  startBtn.disabled = true;
  setBadge('Starting…', 'running');

  try {
    const res = await fetch('/api/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to start crawl');
    }

    setBadge('Crawling…', 'running');
    appendLog(`Started run ${data.runId}`);

    const es = new EventSource(`/api/crawl/${encodeURIComponent(data.runId)}/events`);
    activeEventSource = es;

    es.addEventListener('crawl:visit', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(`Visiting [depth ${msg.depth}] ${msg.url}`);
    });

    es.addEventListener('crawl:discovered', (ev) => {
      const msg = JSON.parse(ev.data);
      currentRoutes.push(msg.route);
      if (!selectedUrl) {
        selectedUrl = msg.route.url;
        renderInspector(msg.route);
      }
      renderRouteList();
      updateKpis(currentRoutes, currentPaths);
      appendLog(`Discovered ${msg.route.path} (${msg.route.forms.length} forms, ${msg.route.interactiveElements.length} controls)`);
    });

    es.addEventListener('crawl:error', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(`ERROR on ${msg.url}: ${msg.message}`);
    });

    es.addEventListener('crawl:complete', (ev) => {
      const msg = JSON.parse(ev.data);
      currentManifest = msg.manifest;
      currentRoutes = msg.manifest.routes;
      currentPaths = msg.manifest.interactionPaths;
      updateKpis(currentRoutes, currentPaths, msg.manifest.durationMs);
      renderRouteList();
      if (selectedUrl) {
        const active = currentRoutes.find((r) => r.url === selectedUrl);
        if (active) renderInspector(active);
      }
      setBadge('Completed', 'ok');
      exportBtn.disabled = false;
      startBtn.disabled = false;
      appendLog(`Completed in ${msg.manifest.durationMs}ms`);
      es.close();
      activeEventSource = null;
    });

    es.onerror = () => {
      if (statusBadge.textContent === 'Crawling…') {
        setBadge('Disconnected', 'warn');
        startBtn.disabled = false;
      }
      es.close();
    };
  } catch (err) {
    setBadge('Failed', 'err');
    startBtn.disabled = false;
    appendLog(`Failed: ${err.message}`);
  }
});
