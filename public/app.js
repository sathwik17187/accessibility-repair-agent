const form = document.getElementById('crawl-form');
const targetUrlInput = document.getElementById('target-url');
const demoFillBtn = document.getElementById('demo-fill-btn');
const startBtn = document.getElementById('start-btn');
const exportBtn = document.getElementById('export-btn');
const exportAuditBtn = document.getElementById('export-audit-btn');
const exportSimBtn = document.getElementById('export-sim-btn');
const statusBadge = document.getElementById('run-status-badge');

const runAuditBtn = document.getElementById('run-audit-btn');
const runSimBtn = document.getElementById('run-sim-btn');
const auditAiToggle = document.getElementById('audit-ai-toggle');
const auditStatusBadge = document.getElementById('audit-status-badge');
const simStatusBadge = document.getElementById('sim-status-badge');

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

const modeTabCrawl = document.getElementById('mode-tab-crawl');
const modeTabAudit = document.getElementById('mode-tab-audit');
const modeTabSim = document.getElementById('mode-tab-sim');
const workspaceCrawl = document.getElementById('workspace-crawl');
const workspaceAudit = document.getElementById('workspace-audit');
const workspaceSim = document.getElementById('workspace-sim');
const auditTabCount = document.getElementById('audit-tab-count');
const simTabCount = document.getElementById('sim-tab-count');

const simCountScenarios = document.getElementById('sim-count-scenarios');
const simCountPassed = document.getElementById('sim-count-passed');
const simCountFailed = document.getElementById('sim-count-failed');
const simCountIssues = document.getElementById('sim-count-issues');
const simListEl = document.getElementById('sim-list');
const simEventLogEl = document.getElementById('sim-event-log');
const simDetailEmpty = document.getElementById('sim-detail-empty');
const simDetailContent = document.getElementById('sim-detail-content');
const simDetailTitle = document.getElementById('sim-detail-title');
const simDetailMeta = document.getElementById('sim-detail-meta');
const simDetailBadge = document.getElementById('sim-detail-badge');
const simDetailBody = document.getElementById('sim-detail-body');

const auditCountViolation = document.getElementById('audit-count-violation');
const auditCountReview = document.getElementById('audit-count-review');
const auditCountBest = document.getElementById('audit-count-best');
const auditCoverageRoutes = document.getElementById('audit-coverage-routes');
const auditCoverageStates = document.getElementById('audit-coverage-states');
const auditCoverageSkipped = document.getElementById('audit-coverage-skipped');
const auditAiBanner = document.getElementById('audit-ai-banner');
const auditSkippedPanel = document.getElementById('audit-skipped-panel');
const auditSkippedList = document.getElementById('audit-skipped-list');

const filterStatus = document.getElementById('filter-status');
const filterSeverity = document.getElementById('filter-severity');
const filterRoute = document.getElementById('filter-route');
const filterRule = document.getElementById('filter-rule');
const findingsVisibleCount = document.getElementById('findings-visible-count');
const findingsListEl = document.getElementById('findings-list');
const auditEventLogEl = document.getElementById('audit-event-log');

const findingDetailEmpty = document.getElementById('finding-detail-empty');
const findingDetailContent = document.getElementById('finding-detail-content');
const findingTitle = document.getElementById('finding-title');
const findingMetaLine = document.getElementById('finding-meta-line');
const findingStatusBadge = document.getElementById('finding-status-badge');
const findingSeverityBadge = document.getElementById('finding-severity-badge');
const findingRuleWcag = document.getElementById('finding-rule-wcag');
const findingDescription = document.getElementById('finding-description');
const findingSelector = document.getElementById('finding-selector');
const findingStates = document.getElementById('finding-states');
const findingFailure = document.getElementById('finding-failure');
const findingRemediation = document.getElementById('finding-remediation');
const findingHelpLink = document.getElementById('finding-help-link');
const findingAiBox = document.getElementById('finding-ai-box');
const findingAiText = document.getElementById('finding-ai-text');
const findingHtml = document.getElementById('finding-html');
const findingScreenshotBox = document.getElementById('finding-screenshot-box');

let currentRoutes = [];
let currentPaths = [];
let currentManifest = null;
let currentAuditReport = null;
let currentSimReport = null;
let selectedUrl = null;
let selectedFindingId = null;
let activeEventSource = null;
let activeAuditEventSource = null;
let activeSimEventSource = null;

function setBadge(el, text, variant) {
  el.textContent = text;
  el.className = `badge badge-${variant}`;
}

function appendLog(listEl, text) {
  const li = document.createElement('li');
  li.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  listEl.appendChild(li);
  listEl.scrollTop = listEl.scrollHeight;
}

function clearElement(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function updateKpis(routes, paths, durationMs = null) {
  kpiRoutes.textContent = String(routes.length);
  kpiForms.textContent = String(routes.reduce((s, r) => s + r.forms.length, 0));
  kpiElements.textContent = String(routes.reduce((s, r) => s + r.interactiveElements.length, 0));
  kpiStates.textContent = String(routes.reduce((s, r) => s + r.pageStates.length, 0));
  kpiPaths.textContent = String(paths.length);
  kpiDuration.textContent = durationMs !== null ? `${(durationMs / 1000).toFixed(2)}s` : '…';
}

function switchWorkspaceMode(mode) {
  const isCrawl = mode === 'crawl';
  const isAudit = mode === 'audit';
  const isSim = mode === 'sim';

  modeTabCrawl.classList.toggle('active', isCrawl);
  modeTabCrawl.setAttribute('aria-selected', String(isCrawl));
  workspaceCrawl.classList.toggle('hidden', !isCrawl);

  modeTabAudit.classList.toggle('active', isAudit);
  modeTabAudit.setAttribute('aria-selected', String(isAudit));
  workspaceAudit.classList.toggle('hidden', !isAudit);

  modeTabSim.classList.toggle('active', isSim);
  modeTabSim.setAttribute('aria-selected', String(isSim));
  workspaceSim.classList.toggle('hidden', !isSim);
}

function setupKeyboardTablist(tablistSelector, onSelect) {
  const tablist = document.querySelector(tablistSelector);
  if (!tablist) return;
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  tabs.forEach((tab, idx) => {
    tab.addEventListener('keydown', (ev) => {
      let nextIdx = -1;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = tabs.length - 1;
      if (nextIdx >= 0) {
        ev.preventDefault();
        tabs[nextIdx].focus();
        onSelect(tabs[nextIdx]);
      }
    });
  });
}

function renderRouteList() {
  const q = routeFilterInput.value.trim().toLowerCase();
  const filtered = currentRoutes.filter(
    (r) =>
      r.path.toLowerCase().includes(q) ||
      r.title.toLowerCase().includes(q) ||
      r.url.toLowerCase().includes(q)
  );

  clearElement(routeListEl);
  if (filtered.length === 0) {
    routeListEl.appendChild(makeEl('li', 'empty-state', 'No matching routes discovered yet.'));
    return;
  }

  for (const route of filtered) {
    const li = document.createElement('li');
    const btn = makeEl('button', `route-item ${route.url === selectedUrl ? 'active' : ''}`);
    btn.type = 'button';

    const top = makeEl('div', 'route-item-top');
    top.appendChild(makeEl('span', '', route.path || '/'));
    top.appendChild(
      makeEl(
        'span',
        `badge ${route.error ? 'badge-err' : 'badge-ok'}`,
        route.error ? 'ERR' : String(route.statusCode ?? 'OK')
      )
    );

    const sub = makeEl(
      'div',
      'route-item-sub',
      `${route.title} · depth ${route.depth} · ${route.forms.length} forms · ${route.interactiveElements.length} controls`
    );

    btn.appendChild(top);
    btn.appendChild(sub);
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
  clearElement(screenshotBox);
  if (route.screenshotDataUrl) {
    const img = document.createElement('img');
    img.src = route.screenshotDataUrl;
    img.alt = `Screenshot of ${route.title}`;
    screenshotBox.appendChild(img);
  } else {
    screenshotBox.textContent = route.error ? `Error: ${route.error}` : 'No screenshot captured';
  }

  // Landmarks
  const landmarksEl = document.getElementById('detail-landmarks');
  clearElement(landmarksEl);
  if (route.landmarks.length) {
    for (const l of route.landmarks) {
      landmarksEl.appendChild(makeEl('li', 'chip', `<${l.tag}> (${l.role})`));
    }
  } else {
    landmarksEl.appendChild(makeEl('li', 'muted', 'No landmarks detected'));
  }

  // Headings
  const headingsEl = document.getElementById('detail-headings');
  clearElement(headingsEl);
  if (route.headings.length) {
    for (const h of route.headings) {
      const li = document.createElement('li');
      li.appendChild(makeEl('strong', '', `H${h.level}`));
      li.appendChild(document.createTextNode(`: ${h.text}`));
      headingsEl.appendChild(li);
    }
  } else {
    headingsEl.appendChild(makeEl('li', 'muted', 'No headings detected'));
  }

  // Links
  document.getElementById('detail-links-summary').textContent =
    `${route.links.internal.length} internal · ${route.links.external.length} external`;
  const linksEl = document.getElementById('detail-links');
  clearElement(linksEl);
  if (route.links.internal.length) {
    for (const u of route.links.internal) {
      const li = document.createElement('li');
      li.appendChild(makeEl('code', '', u));
      linksEl.appendChild(li);
    }
  } else {
    linksEl.appendChild(makeEl('li', 'muted', 'No internal links'));
  }

  // Forms
  const formsEl = document.getElementById('detail-forms');
  clearElement(formsEl);
  if (route.forms.length === 0) {
    formsEl.appendChild(makeEl('p', 'muted', 'No forms discovered on this route.'));
  } else {
    for (const f of route.forms) {
      const card = makeEl('div', 'subcard');
      const header = document.createElement('div');
      header.appendChild(makeEl('strong', '', 'Form '));
      header.appendChild(makeEl('code', '', f.selector));
      header.appendChild(document.createTextNode(` · ${f.method} ${f.action || '(same page)'}`));
      card.appendChild(header);

      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const hRow = document.createElement('tr');
      for (const col of ['Type', 'Name / ID', 'Label', 'Required', 'Selector']) {
        hRow.appendChild(makeEl('th', '', col));
      }
      thead.appendChild(hRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      for (const field of f.fields) {
        const tr = document.createElement('tr');
        tr.appendChild(makeEl('td', '', field.type));
        tr.appendChild(makeEl('td', '', field.name || field.id || '—'));
        const labelTd = document.createElement('td');
        if (field.label) {
          labelTd.textContent = field.label;
        } else {
          labelTd.appendChild(makeEl('span', 'badge badge-warn', 'Missing label'));
        }
        tr.appendChild(labelTd);
        tr.appendChild(makeEl('td', '', field.required ? 'Yes' : 'No'));
        const selTd = document.createElement('td');
        selTd.appendChild(makeEl('code', '', field.selector));
        tr.appendChild(selTd);
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      card.appendChild(table);
      formsEl.appendChild(card);
    }
  }

  // Interactive Elements
  const elementsEl = document.getElementById('detail-elements');
  clearElement(elementsEl);
  if (route.interactiveElements.length === 0) {
    elementsEl.appendChild(makeEl('p', 'muted', 'No interactive controls discovered.'));
  } else {
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');
    for (const col of ['Kind', 'Accessible Name', 'Tag / Role', 'Selector']) {
      hRow.appendChild(makeEl('th', '', col));
    }
    thead.appendChild(hRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const el of route.interactiveElements) {
      const tr = document.createElement('tr');
      const kindTd = document.createElement('td');
      kindTd.appendChild(makeEl('span', 'chip', el.kind));
      tr.appendChild(kindTd);
      tr.appendChild(makeEl('td', '', el.accessibleName));
      const tagTd = document.createElement('td');
      tagTd.appendChild(makeEl('code', '', el.tag));
      if (el.role) tagTd.appendChild(document.createTextNode(` (${el.role})`));
      tr.appendChild(tagTd);
      const selTd = document.createElement('td');
      selTd.appendChild(makeEl('code', '', el.selector));
      tr.appendChild(selTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    elementsEl.appendChild(table);
  }

  // States & Paths
  const statesEl = document.getElementById('detail-states');
  clearElement(statesEl);
  for (const s of route.pageStates) {
    const card = makeEl('div', 'subcard');
    card.appendChild(makeEl('strong', '', s.label));
    const meta = makeEl('div', 'muted');
    meta.appendChild(document.createTextNode('Trigger: '));
    meta.appendChild(makeEl('code', '', s.triggerSelector || 'initial load'));
    meta.appendChild(
      document.createTextNode(
        ` · Revealed dialogs: ${s.revealedDialogs} · New controls: ${s.revealedElements}`
      )
    );
    card.appendChild(meta);
    statesEl.appendChild(card);
  }

  const pathsEl = document.getElementById('detail-paths');
  clearElement(pathsEl);
  if (routePaths.length === 0) {
    pathsEl.appendChild(makeEl('p', 'muted', 'No interaction paths recorded for this route.'));
  } else {
    for (const p of routePaths) {
      const card = makeEl('div', 'subcard');
      const head = document.createElement('div');
      head.appendChild(makeEl('span', 'chip', p.type));
      head.appendChild(document.createTextNode(' '));
      head.appendChild(makeEl('strong', '', p.description));
      card.appendChild(head);
      const ol = makeEl('ol', 'simple-list');
      for (const st of p.steps) {
        ol.appendChild(makeEl('li', '', st));
      }
      card.appendChild(ol);
      pathsEl.appendChild(card);
    }
  }
}

function statusBadgeVariant(status) {
  if (status === 'violation') return 'err';
  if (status === 'needs-review') return 'warn';
  return 'info';
}

function severityBadgeVariant(severity) {
  if (severity === 'critical' || severity === 'serious') return 'err';
  if (severity === 'moderate') return 'warn';
  return 'neutral';
}

function populateAuditFilters(report) {
  const routes = Array.from(new Set(report.findings.map((f) => f.routeUrl))).sort();
  const rules = Array.from(new Set(report.findings.map((f) => f.ruleId))).sort();

  const prevRoute = filterRoute.value;
  clearElement(filterRoute);
  filterRoute.appendChild(makeEl('option', '', 'All routes')).value = '';
  for (const r of routes) {
    const opt = makeEl('option', '', r);
    opt.value = r;
    filterRoute.appendChild(opt);
  }
  filterRoute.value = routes.includes(prevRoute) ? prevRoute : '';

  const prevRule = filterRule.value;
  clearElement(filterRule);
  filterRule.appendChild(makeEl('option', '', 'All rules')).value = '';
  for (const r of rules) {
    const opt = makeEl('option', '', r);
    opt.value = r;
    filterRule.appendChild(opt);
  }
  filterRule.value = rules.includes(prevRule) ? prevRule : '';
}

function getFilteredFindings() {
  if (!currentAuditReport) return [];
  const s = filterStatus.value;
  const sev = filterSeverity.value;
  const route = filterRoute.value;
  const rule = filterRule.value;
  return currentAuditReport.findings.filter((f) => {
    if (s && f.status !== s) return false;
    if (sev && f.severity !== sev) return false;
    if (route && f.routeUrl !== route) return false;
    if (rule && f.ruleId !== rule) return false;
    return true;
  });
}

function renderAuditReport(report) {
  currentAuditReport = report;
  auditTabCount.textContent = String(report.findings.length);
  auditCountViolation.textContent = String(report.summary.byStatus.violation ?? 0);
  auditCountReview.textContent = String(report.summary.byStatus['needs-review'] ?? 0);
  auditCountBest.textContent = String(report.summary.byStatus['best-practice'] ?? 0);
  auditCoverageRoutes.textContent = `${report.coverage.routesAudited} / ${report.coverage.routesPlanned}`;
  auditCoverageStates.textContent = `${report.coverage.statesAudited} / ${report.coverage.statesPlanned}`;
  auditCoverageSkipped.textContent = String(report.coverage.skipped.length);

  if (report.aiReview.enabled) {
    auditAiBanner.classList.remove('hidden');
    auditAiBanner.textContent =
      `Local AI review (${report.tools.ollamaModel || 'unavailable'}): reviewed ${report.aiReview.reviewed}, failed ${report.aiReview.failed}. ${report.aiReview.message || ''}`;
  } else {
    auditAiBanner.classList.add('hidden');
    auditAiBanner.textContent = '';
  }

  clearElement(auditSkippedList);
  if (report.coverage.skipped.length > 0) {
    auditSkippedPanel.classList.remove('hidden');
    for (const sk of report.coverage.skipped) {
      auditSkippedList.appendChild(
        makeEl('li', '', `${sk.routeUrl} [state: ${sk.stateId}] — ${sk.reason}`)
      );
    }
  } else {
    auditSkippedPanel.classList.add('hidden');
  }

  populateAuditFilters(report);
  renderFindingsList();
  exportAuditBtn.disabled = false;
}

function renderFindingsList() {
  const items = getFilteredFindings();
  findingsVisibleCount.textContent = String(items.length);
  clearElement(findingsListEl);

  if (!currentAuditReport) {
    findingsListEl.appendChild(
      makeEl('li', 'empty-state', 'Run a crawl and click Run Audit to inspect findings.')
    );
    return;
  }

  if (items.length === 0) {
    findingsListEl.appendChild(
      makeEl('li', 'empty-state', 'No findings match the active filters.')
    );
    findingDetailContent.classList.add('hidden');
    findingDetailEmpty.classList.remove('hidden');
    return;
  }

  for (const f of items) {
    const li = document.createElement('li');
    const btn = makeEl('button', `route-item ${f.id === selectedFindingId ? 'active' : ''}`);
    btn.type = 'button';

    const top = makeEl('div', 'route-item-top');
    top.appendChild(makeEl('span', '', f.ruleId));
    top.appendChild(makeEl('span', `badge badge-${statusBadgeVariant(f.status)}`, f.status));

    const wcagLabel = f.wcagRef.length ? `WCAG ${f.wcagRef.join(', ')}` : 'best-practice';
    const sub = makeEl('div', 'route-item-sub', `${f.severity} · ${wcagLabel} · ${f.selector}`);

    btn.appendChild(top);
    btn.appendChild(sub);
    btn.addEventListener('click', () => {
      selectedFindingId = f.id;
      renderFindingsList();
      renderFindingDetail(f);
    });
    li.appendChild(btn);
    findingsListEl.appendChild(li);
  }

  const active = items.find((f) => f.id === selectedFindingId) || items[0];
  if (active) {
    selectedFindingId = active.id;
    renderFindingDetail(active);
  }
}

function renderFindingDetail(f) {
  findingDetailEmpty.classList.add('hidden');
  findingDetailContent.classList.remove('hidden');

  findingTitle.textContent = f.title;
  findingMetaLine.textContent = `${f.id} · ${f.routeUrl} · source: ${f.sourceTool}`;
  setBadge(findingStatusBadge, f.status, statusBadgeVariant(f.status));
  setBadge(findingSeverityBadge, f.severity, severityBadgeVariant(f.severity));

  const wcagText = f.wcagRef.length ? `WCAG ${f.wcagRef.join(', ')}` : 'No direct WCAG criterion (best practice)';
  findingRuleWcag.textContent = `${f.ruleId} — ${wcagText}`;
  findingDescription.textContent = f.description;
  findingSelector.textContent = f.selector;

  const also = f.alsoSeenIn.length ? ` (also seen in: ${f.alsoSeenIn.join(', ')})` : '';
  findingStates.textContent = `Primary state: ${f.stateId}${also}`;

  findingFailure.textContent = f.failureSummary;
  findingRemediation.textContent = f.remediationHint;

  if (f.helpUrl) {
    findingHelpLink.href = f.helpUrl;
    findingHelpLink.classList.remove('hidden');
  } else {
    findingHelpLink.classList.add('hidden');
  }

  if (f.aiExplanation) {
    findingAiBox.classList.remove('hidden');
    findingAiText.textContent = f.aiExplanation;
  } else {
    findingAiBox.classList.add('hidden');
    findingAiText.textContent = '';
  }

  // Strictly render untrusted page HTML via textContent (never innerHTML)
  findingHtml.textContent = f.htmlSnippet;

  clearElement(findingScreenshotBox);
  if (f.screenshotPath && currentAuditReport) {
    const filename = f.screenshotPath.split('/').pop();
    const img = document.createElement('img');
    img.src = `/api/audit/${encodeURIComponent(currentAuditReport.runId)}/screenshots/${encodeURIComponent(filename)}`;
    img.alt = `Screenshot evidence for ${f.ruleId} at ${f.selector}`;
    findingScreenshotBox.appendChild(img);
  } else {
    findingScreenshotBox.textContent = 'No screenshot captured for this finding.';
  }
}

// Route detail tab switching
function activateDetailTab(tabBtn) {
  document.querySelectorAll('#inspector-content .tab').forEach((b) => {
    b.classList.remove('active');
    b.setAttribute('aria-selected', 'false');
  });
  document.querySelectorAll('#inspector-content .tab-panel').forEach((p) => p.classList.add('hidden'));

  tabBtn.classList.add('active');
  tabBtn.setAttribute('aria-selected', 'true');
  document.getElementById(`panel-${tabBtn.dataset.tab}`).classList.remove('hidden');
}

document.querySelectorAll('#inspector-content .tab').forEach((tabBtn) => {
  tabBtn.addEventListener('click', () => activateDetailTab(tabBtn));
});
setupKeyboardTablist('#inspector-content .tabs', activateDetailTab);

modeTabCrawl.addEventListener('click', () => switchWorkspaceMode('crawl'));
modeTabAudit.addEventListener('click', () => switchWorkspaceMode('audit'));
modeTabSim.addEventListener('click', () => switchWorkspaceMode('sim'));
setupKeyboardTablist('.main-mode-tabs', (tab) => {
  if (tab === modeTabCrawl) switchWorkspaceMode('crawl');
  else if (tab === modeTabAudit) switchWorkspaceMode('audit');
  else switchWorkspaceMode('sim');
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !workspaceAudit.classList.contains('hidden')) {
    selectedFindingId = null;
    findingDetailContent.classList.add('hidden');
    findingDetailEmpty.classList.remove('hidden');
    renderFindingsList();
  }
});

demoFillBtn.addEventListener('click', () => {
  targetUrlInput.value = `${window.location.origin}/demo-target`;
});

routeFilterInput.addEventListener('input', renderRouteList);
[filterStatus, filterSeverity, filterRoute, filterRule].forEach((el) => {
  el.addEventListener('change', renderFindingsList);
});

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

exportAuditBtn.addEventListener('click', () => {
  if (!currentAuditReport) return;
  const blob = new Blob([JSON.stringify(currentAuditReport, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentAuditReport.runId}-02-audit-findings.json`;
  a.click();
  URL.revokeObjectURL(url);
});

runAuditBtn.addEventListener('click', async () => {
  if (!currentManifest) return;
  if (activeAuditEventSource) {
    activeAuditEventSource.close();
    activeAuditEventSource = null;
  }

  const runId = currentManifest.runId;
  runAuditBtn.disabled = true;
  exportAuditBtn.disabled = true;
  selectedFindingId = null;
  clearElement(auditEventLogEl);
  setBadge(auditStatusBadge, 'Starting Audit…', 'running');
  switchWorkspaceMode('audit');

  try {
    const res = await fetch(`/api/audit/${encodeURIComponent(runId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enableAi: auditAiToggle.checked,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Audit failed to start (HTTP ${res.status})`);
    }

    setBadge(auditStatusBadge, 'Auditing…', 'running');
    appendLog(auditEventLogEl, `Started audit for ${runId}`);

    const es = new EventSource(`/api/audit/${encodeURIComponent(runId)}/events`);
    activeAuditEventSource = es;

    es.addEventListener('audit-started', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(auditEventLogEl, `Planned ${msg.routesPlanned} route(s), ${msg.statesPlanned} state(s)`);
    });

    es.addEventListener('page-audited', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(auditEventLogEl, `Page audited: ${msg.routeUrl} (${msg.findingsCount} findings)`);
    });

    es.addEventListener('state-audited', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(auditEventLogEl, `State audited: ${msg.routeUrl} [${msg.stateId}] (${msg.findingsCount} findings)`);
    });

    es.addEventListener('page-skipped', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(auditEventLogEl, `SKIPPED ${msg.routeUrl} [${msg.stateId}]: ${msg.reason}`);
    });

    es.addEventListener('audit-finished', (ev) => {
      const msg = JSON.parse(ev.data);
      renderAuditReport(msg.report);
      const variant = msg.status === 'complete' ? 'ok' : msg.status === 'partial' ? 'warn' : 'err';
      setBadge(auditStatusBadge, `Audit ${msg.status}`, variant);
      runAuditBtn.disabled = false;
      appendLog(auditEventLogEl, `Audit finished (${msg.status})`);
      es.close();
      activeAuditEventSource = null;
    });

    es.onerror = () => {
      if (auditStatusBadge.textContent === 'Auditing…') {
        setBadge(auditStatusBadge, 'Audit Disconnected', 'warn');
        runAuditBtn.disabled = false;
      }
      es.close();
    };
  } catch (err) {
    setBadge(auditStatusBadge, 'Audit Failed', 'err');
    runAuditBtn.disabled = false;
    appendLog(auditEventLogEl, `Audit failed: ${err.message}`);
  }
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
  if (activeAuditEventSource) {
    activeAuditEventSource.close();
    activeAuditEventSource = null;
  }
  if (activeSimEventSource) {
    activeSimEventSource.close();
    activeSimEventSource = null;
  }

  currentRoutes = [];
  currentPaths = [];
  currentManifest = null;
  currentAuditReport = null;
  currentSimReport = null;
  selectedUrl = null;
  selectedFindingId = null;
  exportBtn.disabled = true;
  exportAuditBtn.disabled = true;
  exportSimBtn.disabled = true;
  runAuditBtn.disabled = true;
  runSimBtn.disabled = true;
  setBadge(auditStatusBadge, 'Audit Idle', 'idle');
  setBadge(simStatusBadge, 'Sim Idle', 'idle');
  auditTabCount.textContent = '0';
  simTabCount.textContent = '0';
  clearElement(eventLogEl);
  inspectorContent.classList.add('hidden');
  inspectorEmpty.classList.remove('hidden');
  switchWorkspaceMode('crawl');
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
  setBadge(statusBadge, 'Starting…', 'running');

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

    setBadge(statusBadge, 'Crawling…', 'running');
    appendLog(eventLogEl, `Started run ${data.runId}`);

    const es = new EventSource(`/api/crawl/${encodeURIComponent(data.runId)}/events`);
    activeEventSource = es;

    es.addEventListener('crawl:visit', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(eventLogEl, `Visiting [depth ${msg.depth}] ${msg.url}`);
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
      appendLog(
        eventLogEl,
        `Discovered ${msg.route.path} (${msg.route.forms.length} forms, ${msg.route.interactiveElements.length} controls)`
      );
    });

    es.addEventListener('crawl:error', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(eventLogEl, `ERROR on ${msg.url}: ${msg.message}`);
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
      setBadge(statusBadge, 'Completed', 'ok');
      exportBtn.disabled = false;
      runAuditBtn.disabled = false;
      runSimBtn.disabled = false;
      startBtn.disabled = false;
      appendLog(eventLogEl, `Completed in ${msg.manifest.durationMs}ms`);
      es.close();
      activeEventSource = null;
    });

    es.onerror = () => {
      if (statusBadge.textContent === 'Crawling…') {
        setBadge(statusBadge, 'Disconnected', 'warn');
        startBtn.disabled = false;
      }
      es.close();
    };
  } catch (err) {
    setBadge(statusBadge, 'Failed', 'err');
    startBtn.disabled = false;
    appendLog(eventLogEl, `Failed: ${err.message}`);
  }
});


function renderSimulationReport(report) {
  currentSimReport = report;
  simTabCount.textContent = String(report.issues.length);
  simCountScenarios.textContent = String(report.coverage.scenariosExecuted);
  const passed = report.scenarios.filter((s) => s.status === 'passed').length;
  simCountPassed.textContent = String(passed);
  simCountFailed.textContent = String(report.coverage.scenariosFailed);
  simCountIssues.textContent = String(report.summary.totalIssues);
  exportSimBtn.disabled = false;

  clearElement(simListEl);
  if (report.scenarios.length === 0 && report.issues.length === 0) {
    simListEl.appendChild(makeEl('li', 'empty-state', 'No scenarios executed.'));
    return;
  }

  for (const issue of report.issues) {
    const li = document.createElement('li');
    const btn = makeEl('button', 'route-item');
    btn.type = 'button';

    const top = makeEl('div', 'route-item-top');
    top.appendChild(makeEl('span', '', issue.title));
    top.appendChild(makeEl('span', 'badge badge-err', issue.severity));
    btn.appendChild(top);
    btn.appendChild(makeEl('div', 'route-item-sub', `${issue.category} · ${issue.selector}`));

    btn.addEventListener('click', () => {
      simDetailEmpty.classList.add('hidden');
      simDetailContent.classList.remove('hidden');
      simDetailTitle.textContent = issue.title;
      simDetailMeta.textContent = `${issue.routeUrl} · step ${issue.stepIndex}`;
      setBadge(simDetailBadge, issue.severity, 'err');
      clearElement(simDetailBody);

      const desc = makeEl('p', '', issue.description);
      const sel = makeEl('p', 'muted', `Selector: ${issue.selector}`);
      const ev = makeEl('pre', 'code-block', issue.evidence);
      simDetailBody.append(desc, sel, ev);

      if (issue.aiObservation) {
        const aiBox = makeEl('div', 'ai-box');
        aiBox.appendChild(makeEl('strong', '', 'AI Observation: '));
        aiBox.appendChild(makeEl('span', '', issue.aiObservation));
        simDetailBody.appendChild(aiBox);
      }
      if (issue.screenshotPath && currentSimReport) {
        const box = makeEl('div', 'screenshot-box');
        const img = document.createElement('img');
        const file = issue.screenshotPath.split('/').pop();
        img.src = `/api/audit/${encodeURIComponent(currentSimReport.runId)}/screenshots/${encodeURIComponent(file)}`;
        img.alt = `Simulation failure screenshot for ${issue.title}`;
        box.appendChild(img);
        simDetailBody.appendChild(box);
      }
    });

    li.appendChild(btn);
    simListEl.appendChild(li);
  }

  for (const sc of report.scenarios) {
    const li = document.createElement('li');
    const btn = makeEl('button', 'route-item');
    btn.type = 'button';

    const top = makeEl('div', 'route-item-top');
    top.appendChild(makeEl('span', '', sc.name));
    const badgeCls = sc.status === 'passed' ? 'badge-ok' : sc.status === 'failed' ? 'badge-err' : 'badge-warn';
    top.appendChild(makeEl('span', `badge ${badgeCls}`, sc.status));
    btn.appendChild(top);
    btn.appendChild(makeEl('div', 'route-item-sub', `${sc.type} · ${sc.stepsExecuted} steps · ${sc.durationMs}ms`));

    btn.addEventListener('click', () => {
      simDetailEmpty.classList.add('hidden');
      simDetailContent.classList.remove('hidden');
      simDetailTitle.textContent = sc.name;
      simDetailMeta.textContent = `${sc.routeUrl} · ${sc.stepsExecuted} steps · ${sc.durationMs}ms`;
      setBadge(simDetailBadge, sc.status, sc.status === 'passed' ? 'ok' : sc.status === 'failed' ? 'err' : 'warn');
      clearElement(simDetailBody);

      const ul = makeEl('ul', 'simple-list');
      for (const line of sc.logs) {
        ul.appendChild(makeEl('li', '', line));
      }
      simDetailBody.appendChild(ul);
    });

    li.appendChild(btn);
    simListEl.appendChild(li);
  }
}

exportSimBtn.addEventListener('click', () => {
  if (!currentSimReport) return;
  const blob = new Blob([JSON.stringify(currentSimReport, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentSimReport.runId}-03-simulation-report.json`;
  a.click();
  URL.revokeObjectURL(url);
});

runSimBtn.addEventListener('click', async () => {
  if (!currentManifest) return;
  if (activeSimEventSource) {
    activeSimEventSource.close();
    activeSimEventSource = null;
  }

  const runId = currentManifest.runId;
  runSimBtn.disabled = true;
  exportSimBtn.disabled = true;
  clearElement(simEventLogEl);
  setBadge(simStatusBadge, 'Simulating…', 'running');
  switchWorkspaceMode('sim');

  try {
    const res = await fetch(`/api/simulate/${encodeURIComponent(runId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enableAi: auditAiToggle.checked }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to start simulation');
    }

    appendLog(simEventLogEl, `Started simulation for ${runId}`);
    const es = new EventSource(`/api/simulate/${encodeURIComponent(runId)}/events`);
    activeSimEventSource = es;

    es.addEventListener('route-sim-started', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(simEventLogEl, `Simulating ${msg.routeUrl}`);
    });

    es.addEventListener('scenario-finished', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(
        simEventLogEl,
        `[${msg.scenario.status}] ${msg.scenario.name} (${msg.scenario.issuesCount} issues)`
      );
    });

    es.addEventListener('route-skipped', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(simEventLogEl, `Skipped ${msg.routeUrl}: ${msg.reason}`);
    });

    es.addEventListener('sim-finished', (ev) => {
      const msg = JSON.parse(ev.data);
      renderSimulationReport(msg.report);
      setBadge(
        simStatusBadge,
        msg.status === 'complete' ? 'Sim Complete' : msg.status === 'partial' ? 'Sim Partial' : 'Sim Failed',
        msg.status === 'complete' ? 'ok' : msg.status === 'partial' ? 'warn' : 'err'
      );
      runSimBtn.disabled = false;
      appendLog(
        simEventLogEl,
        `Simulation finished (${msg.report.coverage.scenariosExecuted} scenarios, ${msg.report.summary.totalIssues} issues)`
      );
      es.close();
      activeSimEventSource = null;
    });

    es.onerror = () => {
      if (simStatusBadge.textContent === 'Simulating…') {
        setBadge(simStatusBadge, 'Sim Disconnected', 'warn');
        runSimBtn.disabled = false;
      }
      es.close();
    };
  } catch (err) {
    setBadge(simStatusBadge, 'Sim Failed', 'err');
    runSimBtn.disabled = false;
    appendLog(simEventLogEl, `Simulation failed: ${err.message}`);
  }
});
