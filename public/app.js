const form = document.getElementById('crawl-form');
const targetUrlInput = document.getElementById('target-url');
const demoFillBtn = document.getElementById('demo-fill-btn');
const startBtn = document.getElementById('start-btn');
const exportBtn = document.getElementById('export-btn');
const exportAuditBtn = document.getElementById('export-audit-btn');
const exportSimBtn = document.getElementById('export-sim-btn');
const exportRcBtn = document.getElementById('export-rc-btn');
const exportRepairBtn = document.getElementById('export-repair-btn');
const exportEvalBtn = document.getElementById('export-eval-btn');
const statusBadge = document.getElementById('run-status-badge');

const runAuditBtn = document.getElementById('run-audit-btn');
const runSimBtn = document.getElementById('run-sim-btn');
const runRcBtn = document.getElementById('run-rc-btn');
const runRepairBtn = document.getElementById('run-repair-btn');
const runEvalBtn = document.getElementById('run-eval-btn');
const runObsBtn = document.getElementById('run-obs-btn');
const auditAiToggle = document.getElementById('audit-ai-toggle');
const auditStatusBadge = document.getElementById('audit-status-badge');
const simStatusBadge = document.getElementById('sim-status-badge');
const rcStatusBadge = document.getElementById('rc-status-badge');
const repairStatusBadge = document.getElementById('repair-status-badge');
const evalStatusBadge = document.getElementById('eval-status-badge');
const obsStatusBadge = document.getElementById('obs-status-badge');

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
const modeTabRc = document.getElementById('mode-tab-rc');
const modeTabRepair = document.getElementById('mode-tab-repair');
const modeTabEval = document.getElementById('mode-tab-eval');
const modeTabObs = document.getElementById('mode-tab-obs');
const workspaceCrawl = document.getElementById('workspace-crawl');
const workspaceAudit = document.getElementById('workspace-audit');
const workspaceSim = document.getElementById('workspace-sim');
const workspaceRc = document.getElementById('workspace-rc');
const workspaceRepair = document.getElementById('workspace-repair');
const workspaceEval = document.getElementById('workspace-eval');
const workspaceObs = document.getElementById('workspace-obs');
const auditTabCount = document.getElementById('audit-tab-count');
const simTabCount = document.getElementById('sim-tab-count');
const rcTabCount = document.getElementById('rc-tab-count');
const repairTabCount = document.getElementById('repair-tab-count');

const evalStatusVal = document.getElementById('eval-status-val');
const evalBeforeAfter = document.getElementById('eval-before-after');
const evalResolved = document.getElementById('eval-resolved');
const evalPersistent = document.getElementById('eval-persistent');
const evalRegressed = document.getElementById('eval-regressed');
const evalRate = document.getElementById('eval-rate');
const evalDiffContainer = document.getElementById('eval-diff-container');
const evalEventLogEl = document.getElementById('eval-event-log');

const repairSrcDirInput = document.getElementById('repair-src-dir');
const repairBuildCmdInput = document.getElementById('repair-build-cmd');
const repairCountTotal = document.getElementById('repair-count-total');
const repairCountApplied = document.getElementById('repair-count-applied');
const repairCountSkipped = document.getElementById('repair-count-skipped');
const repairCountAi = document.getElementById('repair-count-ai');
const repairBuildStatus = document.getElementById('repair-build-status');
const repairReportStatus = document.getElementById('repair-report-status');
const repairListEl = document.getElementById('repair-list');
const repairEventLogEl = document.getElementById('repair-event-log');
const repairDetailEmpty = document.getElementById('repair-detail-empty');
const repairDetailContent = document.getElementById('repair-detail-content');
const repairDetailTitle = document.getElementById('repair-detail-title');
const repairDetailMeta = document.getElementById('repair-detail-meta');
const repairDetailBadge = document.getElementById('repair-detail-badge');
const repairDetailSummary = document.getElementById('repair-detail-summary');
const repairDetailDiff = document.getElementById('repair-detail-diff');

const rcSrcDirInput = document.getElementById('rc-src-dir');
const rcSeverityFilter = document.getElementById('rc-severity-filter');
const rcCountGroups = document.getElementById('rc-count-groups');
const rcCountAudit = document.getElementById('rc-count-audit');
const rcCountSim = document.getElementById('rc-count-sim');
const rcCountMatched = document.getElementById('rc-count-matched');
const rcCountFiles = document.getElementById('rc-count-files');
const rcReportStatus = document.getElementById('rc-report-status');
const rcVisibleCount = document.getElementById('rc-visible-count');
const rcListEl = document.getElementById('rc-list');
const rcEventLogEl = document.getElementById('rc-event-log');
const rcDetailEmpty = document.getElementById('rc-detail-empty');
const rcDetailContent = document.getElementById('rc-detail-content');
const rcDetailTitle = document.getElementById('rc-detail-title');
const rcDetailMeta = document.getElementById('rc-detail-meta');
const rcDetailSeverity = document.getElementById('rc-detail-severity');
const rcDetailConfidence = document.getElementById('rc-detail-confidence');
const rcDetailBody = document.getElementById('rc-detail-body');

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
let currentRcReport = null;
let currentRepairReport = null;
let currentEvalReport = null;
let selectedUrl = null;
let selectedFindingId = null;
let selectedRcGroupId = null;
let selectedPatchId = null;
let activeEventSource = null;
let activeAuditEventSource = null;
let activeSimEventSource = null;
let activeRcEventSource = null;
let activeRepairEventSource = null;
let activeEvalEventSource = null;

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
  const isRc = mode === 'rc';
  const isRepair = mode === 'repair';
  const isEval = mode === 'eval';
  const isObs = mode === 'obs';

  modeTabCrawl.classList.toggle('active', isCrawl);
  modeTabCrawl.setAttribute('aria-selected', String(isCrawl));
  workspaceCrawl.classList.toggle('hidden', !isCrawl);

  modeTabAudit.classList.toggle('active', isAudit);
  modeTabAudit.setAttribute('aria-selected', String(isAudit));
  workspaceAudit.classList.toggle('hidden', !isAudit);

  modeTabSim.classList.toggle('active', isSim);
  modeTabSim.setAttribute('aria-selected', String(isSim));
  workspaceSim.classList.toggle('hidden', !isSim);

  modeTabRc.classList.toggle('active', isRc);
  modeTabRc.setAttribute('aria-selected', String(isRc));
  workspaceRc.classList.toggle('hidden', !isRc);

  modeTabRepair.classList.toggle('active', isRepair);
  modeTabRepair.setAttribute('aria-selected', String(isRepair));
  workspaceRepair.classList.toggle('hidden', !isRepair);

  modeTabEval.classList.toggle('active', isEval);
  modeTabEval.setAttribute('aria-selected', String(isEval));
  workspaceEval.classList.toggle('hidden', !isEval);

  modeTabObs.classList.toggle('active', isObs);
  modeTabObs.setAttribute('aria-selected', String(isObs));
  workspaceObs.classList.toggle('hidden', !isObs);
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
modeTabRc.addEventListener('click', () => switchWorkspaceMode('rc'));
modeTabRepair.addEventListener('click', () => switchWorkspaceMode('repair'));
modeTabEval.addEventListener('click', () => switchWorkspaceMode('eval'));
modeTabObs.addEventListener('click', () => switchWorkspaceMode('obs'));
setupKeyboardTablist('.main-mode-tabs', (tab) => {
  if (tab === modeTabCrawl) switchWorkspaceMode('crawl');
  else if (tab === modeTabAudit) switchWorkspaceMode('audit');
  else if (tab === modeTabSim) switchWorkspaceMode('sim');
  else if (tab === modeTabRc) switchWorkspaceMode('rc');
  else if (tab === modeTabRepair) switchWorkspaceMode('repair');
  else if (tab === modeTabEval) switchWorkspaceMode('eval');
  else switchWorkspaceMode('obs');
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
      runRcBtn.disabled = false;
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
  if (activeRcEventSource) {
    activeRcEventSource.close();
    activeRcEventSource = null;
  }

  currentRoutes = [];
  currentPaths = [];
  currentManifest = null;
  currentAuditReport = null;
  currentSimReport = null;
  currentRcReport = null;
  selectedUrl = null;
  selectedFindingId = null;
  selectedRcGroupId = null;
  exportBtn.disabled = true;
  exportAuditBtn.disabled = true;
  exportSimBtn.disabled = true;
  exportRcBtn.disabled = true;
  runAuditBtn.disabled = true;
  runSimBtn.disabled = true;
  runRcBtn.disabled = true;
  runObsBtn.disabled = true;
  setBadge(auditStatusBadge, 'Audit Idle', 'idle');
  setBadge(simStatusBadge, 'Sim Idle', 'idle');
  setBadge(rcStatusBadge, 'RC Idle', 'idle');
  setBadge(obsStatusBadge, 'Obs Idle', 'idle');
  auditTabCount.textContent = '0';
  simTabCount.textContent = '0';
  rcTabCount.textContent = '0';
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
      runObsBtn.disabled = false;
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
      runRcBtn.disabled = false;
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

// --- Root-Cause Agent UI ---
function renderRootCauseGroupList() {
  if (!currentRcReport) return;
  const sev = rcSeverityFilter.value;
  const items = currentRcReport.groups.filter((g) => !sev || g.severity === sev);
  rcVisibleCount.textContent = String(items.length);
  clearElement(rcListEl);

  if (items.length === 0) {
    rcListEl.appendChild(makeEl('li', 'empty-state', 'No root-cause groups match the filter.'));
    rcDetailContent.classList.add('hidden');
    rcDetailEmpty.classList.remove('hidden');
    return;
  }

  for (const g of items) {
    const li = document.createElement('li');
    const btn = makeEl('button', `route-item ${g.id === selectedRcGroupId ? 'active' : ''}`);
    btn.type = 'button';

    const top = makeEl('div', 'route-item-top');
    top.appendChild(makeEl('span', '', g.title));
    top.appendChild(makeEl('span', `badge badge-${severityBadgeVariant(g.severity)}`, g.severity));

    const totalLinked = g.linkedAuditFindingIds.length + g.linkedSimulationIssueIds.length;
    const sub = makeEl(
      'div',
      'route-item-sub',
      `${g.category} · ${totalLinked} linked · ${g.affectedRoutes.length} route(s) · ${g.suspectedFiles.length} file match(es)`
    );
    btn.append(top, sub);
    btn.addEventListener('click', () => {
      selectedRcGroupId = g.id;
      renderRootCauseGroupList();
      renderRootCauseDetail(g);
    });
    li.appendChild(btn);
    rcListEl.appendChild(li);
  }

  const active = items.find((g) => g.id === selectedRcGroupId) || items[0];
  if (active) {
    selectedRcGroupId = active.id;
    renderRootCauseDetail(active);
  }
}

function renderRootCauseDetail(g) {
  rcDetailEmpty.classList.add('hidden');
  rcDetailContent.classList.remove('hidden');

  rcDetailTitle.textContent = g.title;
  rcDetailMeta.textContent = `${g.id} · ${g.category} · pattern: ${g.normalizedPattern}`;
  setBadge(rcDetailSeverity, g.severity, severityBadgeVariant(g.severity));
  setBadge(rcDetailConfidence, `confidence: ${g.confidence}`, 'info');
  clearElement(rcDetailBody);

  const routesSec = document.createElement('div');
  routesSec.appendChild(makeEl('h3', '', `Affected Routes (${g.affectedRoutes.length})`));
  const routesUl = makeEl('ul', 'simple-list');
  for (const r of g.affectedRoutes) routesUl.appendChild(makeEl('li', '', r));
  routesSec.appendChild(routesUl);

  const stratSec = document.createElement('div');
  stratSec.appendChild(makeEl('h3', '', 'Remediation Strategy'));
  stratSec.appendChild(makeEl('p', '', g.remediationStrategy));

  const linksSec = document.createElement('div');
  linksSec.appendChild(makeEl('h3', '', 'Linked Findings & Issues'));
  linksSec.appendChild(
    makeEl(
      'p',
      'muted',
      `Audit findings (${g.linkedAuditFindingIds.length}): ${g.linkedAuditFindingIds.join(', ') || 'none'}`
    )
  );
  linksSec.appendChild(
    makeEl(
      'p',
      'muted',
      `Simulation issues (${g.linkedSimulationIssueIds.length}): ${g.linkedSimulationIssueIds.join(', ') || 'none'}`
    )
  );

  const filesSec = document.createElement('div');
  filesSec.appendChild(makeEl('h3', '', `Suspected Source Files (${g.suspectedFiles.length})`));
  if (g.suspectedFiles.length === 0) {
    filesSec.appendChild(makeEl('p', 'muted', 'No source file match found (provide a Target Source Directory to map selectors to code).'));
  } else {
    for (const sf of g.suspectedFiles) {
      const card = makeEl('div', 'subcard');
      card.appendChild(
        makeEl('div', '', `${sf.filePath}:${sf.lineStart} (matched ${sf.matchKind} "${sf.matchedToken}", score ${sf.score})`)
      );
      card.appendChild(makeEl('pre', 'code-block', sf.snippet));
      filesSec.appendChild(card);
    }
  }

  rcDetailBody.append(routesSec, stratSec, linksSec, filesSec);

  if (g.aiSummary) {
    const aiBox = makeEl('div', 'ai-box');
    aiBox.appendChild(makeEl('strong', '', 'AI Summary: '));
    aiBox.appendChild(makeEl('span', '', g.aiSummary));
    rcDetailBody.appendChild(aiBox);
  }
}

function renderRootCauseReport(report) {
  currentRcReport = report;
  rcTabCount.textContent = String(report.summary.totalGroups);
  rcCountGroups.textContent = String(report.summary.totalGroups);
  rcCountAudit.textContent = String(report.summary.totalAuditFindingsLinked);
  rcCountSim.textContent = String(report.summary.totalSimulationIssuesLinked);
  rcCountMatched.textContent = String(report.summary.groupsWithSourceMatch);
  rcCountFiles.textContent = String(report.inputs.filesIndexed);
  rcReportStatus.textContent = report.status;
  exportRcBtn.disabled = false;
  runRepairBtn.disabled = false;
  renderRootCauseGroupList();
}

rcSeverityFilter.addEventListener('change', renderRootCauseGroupList);

exportRcBtn.addEventListener('click', () => {
  if (!currentRcReport) return;
  const blob = new Blob([JSON.stringify(currentRcReport, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentRcReport.runId}-04-root-causes.json`;
  a.click();
  URL.revokeObjectURL(url);
});

runRcBtn.addEventListener('click', async () => {
  if (!currentManifest) return;
  if (activeRcEventSource) {
    activeRcEventSource.close();
    activeRcEventSource = null;
  }

  const runId = currentManifest.runId;
  runRcBtn.disabled = true;
  exportRcBtn.disabled = true;
  selectedRcGroupId = null;
  clearElement(rcEventLogEl);
  setBadge(rcStatusBadge, 'Clustering…', 'running');
  switchWorkspaceMode('rc');

  const body = { enableAi: auditAiToggle.checked };
  const srcDir = rcSrcDirInput.value.trim();
  if (srcDir) body.targetSrcDir = srcDir;

  try {
    const res = await fetch(`/api/root-cause/${encodeURIComponent(runId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Root-cause analysis failed (HTTP ${res.status})`);
    }

    appendLog(rcEventLogEl, `Started root-cause analysis for ${runId}`);
    const es = new EventSource(`/api/root-cause/${encodeURIComponent(runId)}/events`);
    activeRcEventSource = es;

    es.addEventListener('rc-indexed', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(rcEventLogEl, `Indexed ${msg.filesIndexed} source file(s)`);
    });

    es.addEventListener('rc-clustered', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(rcEventLogEl, `Clustered into ${msg.groupsCount} root-cause group(s)`);
    });

    es.addEventListener('rc-finished', (ev) => {
      const msg = JSON.parse(ev.data);
      renderRootCauseReport(msg.report);
      setBadge(
        rcStatusBadge,
        msg.status === 'complete' ? 'RC Complete' : msg.status === 'partial' ? 'RC Partial' : 'RC Failed',
        msg.status === 'complete' ? 'ok' : msg.status === 'partial' ? 'warn' : 'err'
      );
      runRcBtn.disabled = false;
      appendLog(rcEventLogEl, `Finished (${msg.report.summary.totalGroups} groups)`);
      es.close();
      activeRcEventSource = null;
    });

    es.addEventListener('rc-error', (ev) => {
      const msg = JSON.parse(ev.data);
      setBadge(rcStatusBadge, 'RC Failed', 'err');
      runRcBtn.disabled = false;
      appendLog(rcEventLogEl, `ERROR: ${msg.message}`);
      es.close();
      activeRcEventSource = null;
    });

    es.onerror = async () => {
      es.close();
      activeRcEventSource = null;
      if (rcStatusBadge.textContent === 'Clustering…') {
        try {
          const pollRes = await fetch(`/api/root-cause/${encodeURIComponent(runId)}`);
          if (pollRes.ok) {
            const pollData = await pollRes.json();
            if (pollData.report) {
              renderRootCauseReport(pollData.report);
              setBadge(rcStatusBadge, pollData.status === 'complete' ? 'RC Complete' : 'RC Partial', pollData.status === 'complete' ? 'ok' : 'warn');
              runRcBtn.disabled = false;
              return;
            }
          }
        } catch {
          // ignore fallback error
        }
        setBadge(rcStatusBadge, 'RC Disconnected', 'warn');
        runRcBtn.disabled = false;
      }
    };
  } catch (err) {
    setBadge(rcStatusBadge, 'RC Failed', 'err');
    runRcBtn.disabled = false;
    appendLog(rcEventLogEl, `Failed: ${err.message}`);
  }
});


const obsHealthEl = document.getElementById('obs-health');
const obsStageEl = document.getElementById('obs-stage');
const obsClassEl = document.getElementById('obs-classification');
const obsEventsCountEl = document.getElementById('obs-events-count');
const obsRootCauseEl = document.getElementById('obs-root-cause');
const obsAiBoxEl = document.getElementById('obs-ai-box');
const obsRecoveryListEl = document.getElementById('obs-recovery-list');
const obsMetricsTableEl = document.getElementById('obs-metrics-table');
const obsEventsLogEl = document.getElementById('obs-events-log');

runObsBtn.addEventListener('click', async () => {
  if (!currentManifest) return;
  const runId = currentManifest.runId;
  runObsBtn.disabled = true;
  setBadge(obsStatusBadge, 'Observing…', 'running');
  switchWorkspaceMode('obs');

  try {
    const [obsRes, telRes] = await Promise.all([
      fetch(`/api/observe/${encodeURIComponent(runId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enableAi: auditAiToggle.checked }),
      }),
      fetch(`/api/telemetry/${encodeURIComponent(runId)}`),
    ]);

    const obsData = await obsRes.json();
    if (!obsRes.ok) throw new Error(obsData.error || 'Observatory failed');
    const telData = telRes.ok ? await telRes.json() : { events: [] };

    const r = obsData.report;
    obsHealthEl.textContent = r.overallHealth;
    obsStageEl.textContent = r.failingStage || 'None';
    obsClassEl.textContent = r.classification;
    obsEventsCountEl.textContent = String((telData.events || []).length);
    obsRootCauseEl.textContent = r.rootCause;

    if (r.aiDiagnosis) {
      obsAiBoxEl.classList.remove('hidden');
      obsAiBoxEl.textContent = `AI Diagnosis: ${r.aiDiagnosis}`;
    } else {
      obsAiBoxEl.classList.add('hidden');
      obsAiBoxEl.textContent = '';
    }

    clearElement(obsRecoveryListEl);
    for (const step of r.recoverySteps) {
      obsRecoveryListEl.appendChild(makeEl('li', '', step));
    }

    clearElement(obsMetricsTableEl);
    const tbl = document.createElement('table');
    const thead = document.createElement('thead');
    const htr = document.createElement('tr');
    ['Stage', 'Status', 'Attempts', 'Duration (ms)', 'Errors'].forEach((h) =>
      htr.appendChild(makeEl('th', '', h))
    );
    thead.appendChild(htr);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const m of r.stageMetrics) {
      const tr = document.createElement('tr');
      tr.appendChild(makeEl('td', '', m.stage));
      tr.appendChild(makeEl('td', '', m.status));
      tr.appendChild(makeEl('td', '', String(m.attempts)));
      tr.appendChild(makeEl('td', '', String(m.durationMs)));
      tr.appendChild(makeEl('td', '', String(m.errors.length)));
      tbody.appendChild(tr);
    }
    tbl.appendChild(tbody);
    obsMetricsTableEl.appendChild(tbl);

    clearElement(obsEventsLogEl);
    for (const ev of (telData.events || []).slice(-50)) {
      appendLog(obsEventsLogEl, `[${ev.stage}] ${ev.eventType}: ${ev.message}`);
    }

    setBadge(
      obsStatusBadge,
      r.overallHealth === 'healthy' ? 'Healthy' : r.overallHealth === 'degraded' ? 'Degraded' : 'Failed',
      r.overallHealth === 'healthy' ? 'ok' : r.overallHealth === 'degraded' ? 'warn' : 'err'
    );
  } catch (err) {
    setBadge(obsStatusBadge, 'Obs Error', 'err');
    obsRootCauseEl.textContent = `Observatory failed: ${err.message}`;
  } finally {
    runObsBtn.disabled = false;
  }
});


const runPipelineBtn = document.getElementById('run-pipeline-btn');

runPipelineBtn.addEventListener('click', async () => {
  const targetUrl = targetUrlInput.value.trim();
  if (!targetUrl) {
    targetUrlInput.focus();
    return;
  }

  runPipelineBtn.disabled = true;
  startBtn.disabled = true;
  setBadge(statusBadge, 'LangGraph Running…', 'running');
  setBadge(auditStatusBadge, 'Pending…', 'running');
  setBadge(simStatusBadge, 'Pending…', 'running');
  setBadge(rcStatusBadge, 'Pending…', 'running');
  setBadge(obsStatusBadge, 'Pending…', 'running');
  clearElement(eventLogEl);
  appendLog(eventLogEl, `Starting LangGraph pipeline for ${targetUrl}`);

  try {
    const startRes = await fetch('/api/pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUrl,
        maxDepth: Number(document.getElementById('max-depth').value),
        maxPages: Number(document.getElementById('max-pages').value),
        targetSrcDir: rcSrcDirInput.value.trim() || undefined,
        enableAi: auditAiToggle.checked,
      }),
    });
    const startData = await startRes.json();
    if (!startRes.ok) throw new Error(startData.error || 'Failed to start LangGraph pipeline');

    const runId = startData.runId;
    appendLog(eventLogEl, `LangGraph runId: ${runId}`);

    let pollData = null;
    while (true) {
      await new Promise((r) => setTimeout(r, 900));
      const pollRes = await fetch(`/api/pipeline/${encodeURIComponent(runId)}`);
      if (!pollRes.ok) throw new Error('Failed to poll LangGraph pipeline');
      pollData = await pollRes.json();
      if (pollData.status !== 'running') break;
    }

    const res = pollData.result;
    if (res?.crawlManifest) {
      currentManifest = res.crawlManifest;
      currentRoutes = res.crawlManifest.routes;
      currentPaths = res.crawlManifest.interactionPaths;
      updateKpis(currentRoutes, currentPaths, res.crawlManifest.durationMs);
      renderRouteList();
      if (currentRoutes[0]) {
        selectedUrl = currentRoutes[0].url;
        renderInspector(currentRoutes[0]);
      }
      exportBtn.disabled = false;
      runAuditBtn.disabled = false;
      runSimBtn.disabled = false;
      runRcBtn.disabled = false;
      runObsBtn.disabled = false;
    }
    if (res?.auditReport) {
      renderAuditReport(res.auditReport);
      setBadge(auditStatusBadge, 'Audit Complete', 'ok');
    } else {
      setBadge(auditStatusBadge, 'Audit Skipped', 'warn');
    }
    if (res?.simulationReport) {
      renderSimulationReport(res.simulationReport);
      setBadge(simStatusBadge, 'Sim Complete', 'ok');
    } else {
      setBadge(simStatusBadge, 'Sim Skipped', 'warn');
    }
    if (res?.rootCauseReport) {
      renderRootCauseReport(res.rootCauseReport);
      setBadge(rcStatusBadge, 'RC Complete', 'ok');
      runRepairBtn.disabled = false;
    } else {
      setBadge(rcStatusBadge, 'RC Skipped', 'warn');
    }
    if (res?.observatory) {
      const r = res.observatory;
      obsHealthEl.textContent = r.overallHealth;
      obsStageEl.textContent = r.failingStage || 'None';
      obsClassEl.textContent = r.classification;
      obsRootCauseEl.textContent = r.rootCause;
      setBadge(
        obsStatusBadge,
        r.overallHealth === 'healthy' ? 'Healthy' : r.overallHealth === 'degraded' ? 'Degraded' : 'Failed',
        r.overallHealth === 'healthy' ? 'ok' : r.overallHealth === 'degraded' ? 'warn' : 'err'
      );
    }

    setBadge(
      statusBadge,
      pollData.status === 'complete' ? 'Pipeline Complete' : pollData.status === 'partial' ? 'Pipeline Partial' : 'Pipeline Failed',
      pollData.status === 'complete' ? 'ok' : pollData.status === 'partial' ? 'warn' : 'err'
    );
    appendLog(eventLogEl, `LangGraph pipeline finished (${pollData.status})`);
  } catch (err) {
    setBadge(statusBadge, 'Pipeline Failed', 'err');
    appendLog(eventLogEl, `LangGraph pipeline failed: ${err.message}`);
  } finally {
    runPipelineBtn.disabled = false;
    startBtn.disabled = false;
  }
});

// --- Repair Agent UI ---
function renderRepairReport(report) {
  currentRepairReport = report;
  repairTabCount.textContent = String(report.summary.patchesApplied);
  repairCountTotal.textContent = String(report.summary.totalGroups);
  repairCountApplied.textContent = String(report.summary.patchesApplied);
  repairCountSkipped.textContent = String(report.summary.skippedGroups);
  repairCountAi.textContent = String(report.aiReview.usedForPatches);
  repairBuildStatus.textContent =
    report.buildPassed === null ? 'Not run' : report.buildPassed ? 'Passed' : 'Failed';
  repairReportStatus.textContent = report.status;
  exportRepairBtn.disabled = false;
  runEvalBtn.disabled = false;

  clearElement(repairListEl);
  if (report.patches.length === 0) {
    repairListEl.appendChild(makeEl('li', 'empty-state', 'No patches generated.'));
    repairDetailContent.classList.add('hidden');
    repairDetailEmpty.classList.remove('hidden');
    return;
  }

  for (const p of report.patches) {
    const li = document.createElement('li');
    const btn = makeEl('button', `route-item ${p.id === selectedPatchId ? 'active' : ''}`);
    btn.type = 'button';

    const top = makeEl('div', 'route-item-top');
    top.appendChild(makeEl('span', '', p.groupTitle));
    top.appendChild(makeEl('span', `badge ${p.applied ? 'badge-ok' : 'badge-warn'}`, p.strategy));

    const sub = makeEl('div', 'route-item-sub', p.filePath || p.reason || 'unmapped');
    btn.append(top, sub);
    btn.addEventListener('click', () => {
      selectedPatchId = p.id;
      renderRepairDetail(p);
      renderRepairReport(report);
    });
    li.appendChild(btn);
    repairListEl.appendChild(li);
  }

  const active = report.patches.find((p) => p.id === selectedPatchId) || report.patches[0];
  if (active) {
    selectedPatchId = active.id;
    renderRepairDetail(active);
  }
}

function renderRepairDetail(p) {
  repairDetailEmpty.classList.add('hidden');
  repairDetailContent.classList.remove('hidden');
  repairDetailTitle.textContent = p.groupTitle;
  repairDetailMeta.textContent = `${p.id} · ${p.filePath || 'no file'} · applied: ${p.applied} · buildVerified: ${p.buildVerified ?? 'n/a'}`;
  setBadge(repairDetailBadge, p.strategy, p.applied ? 'ok' : 'warn');
  repairDetailSummary.textContent = p.summary;
  repairDetailDiff.textContent = p.unifiedDiff || '(No diff generated for this group.)';
}

exportRepairBtn.addEventListener('click', () => {
  if (!currentRepairReport) return;
  const blob = new Blob([JSON.stringify(currentRepairReport, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentRepairReport.runId}-05-repairs.json`;
  a.click();
  URL.revokeObjectURL(url);
});

runRepairBtn.addEventListener('click', async () => {
  if (!currentManifest && !currentRcReport) return;
  if (activeRepairEventSource) {
    activeRepairEventSource.close();
    activeRepairEventSource = null;
  }

  const runId = currentRcReport?.runId || currentManifest?.runId;
  runRepairBtn.disabled = true;
  exportRepairBtn.disabled = true;
  selectedPatchId = null;
  clearElement(repairEventLogEl);
  setBadge(repairStatusBadge, 'Patching…', 'running');
  switchWorkspaceMode('repair');

  const body = { enableAi: auditAiToggle.checked };
  const srcDir = repairSrcDirInput.value.trim() || rcSrcDirInput.value.trim();
  const buildCmd = repairBuildCmdInput.value.trim();
  if (srcDir) body.targetSrcDir = srcDir;
  if (buildCmd) body.buildCommand = buildCmd;

  try {
    const res = await fetch(`/api/repair/${encodeURIComponent(runId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Repair failed to start (HTTP ${res.status})`);
    }

    appendLog(repairEventLogEl, `Started repair for ${runId}`);
    const es = new EventSource(`/api/repair/${encodeURIComponent(runId)}/events`);
    activeRepairEventSource = es;

    es.addEventListener('repair-group-processed', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(repairEventLogEl, `${msg.groupId}: ${msg.strategy} (applied=${msg.applied})`);
    });

    es.addEventListener('repair-build-checked', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(repairEventLogEl, `Build check "${msg.command}": ${msg.passed ? 'PASSED' : 'FAILED'}`);
    });

    es.addEventListener('repair-finished', (ev) => {
      const msg = JSON.parse(ev.data);
      renderRepairReport(msg.report);
      setBadge(
        repairStatusBadge,
        msg.status === 'complete' ? 'Repair Complete' : msg.status === 'partial' ? 'Repair Partial' : 'Repair Failed',
        msg.status === 'complete' ? 'ok' : msg.status === 'partial' ? 'warn' : 'err'
      );
      runRepairBtn.disabled = false;
      appendLog(repairEventLogEl, `Repair finished (${msg.report.summary.patchesApplied} patches applied)`);
      es.close();
      activeRepairEventSource = null;
    });

    es.onerror = () => {
      if (repairStatusBadge.textContent === 'Patching…') {
        setBadge(repairStatusBadge, 'Repair Disconnected', 'warn');
        runRepairBtn.disabled = false;
      }
      es.close();
    };
  } catch (err) {
    setBadge(repairStatusBadge, 'Repair Failed', 'err');
    runRepairBtn.disabled = false;
    appendLog(repairEventLogEl, `Failed: ${err.message}`);
  }
});

// --- Evaluator Agent UI ---
function renderEvaluationReport(report) {
  currentEvalReport = report;
  evalStatusVal.textContent = report.status;
  const beforeTotal = report.baseline.auditFindingsCount + report.baseline.simulationIssuesCount;
  const afterTotal = report.after.auditFindingsCount + report.after.simulationIssuesCount;
  evalBeforeAfter.textContent = `${beforeTotal} → ${afterTotal}`;
  evalResolved.textContent = String(report.metrics.auditResolvedCount + report.metrics.simResolvedCount);
  evalPersistent.textContent = String(report.metrics.auditPersistentCount + report.metrics.simPersistentCount);
  evalRegressed.textContent = String(report.metrics.auditRegressedCount + report.metrics.simRegressedCount);
  evalRate.textContent = `${(report.metrics.resolutionRate * 100).toFixed(1)}%`;
  exportEvalBtn.disabled = false;

  clearElement(evalDiffContainer);
  if (report.diff.entries.length === 0) {
    evalDiffContainer.appendChild(makeEl('p', 'muted', 'No baseline or post-repair findings to diff.'));
    return;
  }

  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const hRow = document.createElement('tr');
  for (const col of ['Outcome', 'Source', 'Severity', 'Rule / Category', 'Route', 'Selector']) {
    hRow.appendChild(makeEl('th', '', col));
  }
  thead.appendChild(hRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const entry of report.diff.entries) {
    const tr = document.createElement('tr');
    const outTd = document.createElement('td');
    const variant = entry.outcome === 'resolved' ? 'ok' : entry.outcome === 'regressed' ? 'err' : 'warn';
    outTd.appendChild(makeEl('span', `badge badge-${variant}`, entry.outcome));
    tr.append(
      outTd,
      makeEl('td', '', entry.source),
      makeEl('td', '', entry.severity),
      makeEl('td', '', entry.ruleOrCategory),
      makeEl('td', '', entry.routePath),
      makeEl('td', '', entry.selector)
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  evalDiffContainer.appendChild(table);
}

exportEvalBtn.addEventListener('click', () => {
  if (!currentEvalReport) return;
  const blob = new Blob([JSON.stringify(currentEvalReport, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentEvalReport.runId}-06-evaluation-report.json`;
  a.click();
  URL.revokeObjectURL(url);
});

runEvalBtn.addEventListener('click', async () => {
  const runId = currentRepairReport?.runId || currentManifest?.runId;
  if (!runId) return;
  if (activeEvalEventSource) {
    activeEvalEventSource.close();
    activeEvalEventSource = null;
  }

  runEvalBtn.disabled = true;
  exportEvalBtn.disabled = true;
  clearElement(evalEventLogEl);
  setBadge(evalStatusBadge, 'Evaluating…', 'running');
  switchWorkspaceMode('eval');

  try {
    const res = await fetch(`/api/evaluate/${encodeURIComponent(runId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Evaluation failed (HTTP ${res.status})`);

    appendLog(evalEventLogEl, `Started evaluation for ${runId}`);
    const es = new EventSource(`/api/evaluate/${encodeURIComponent(runId)}/events`);
    activeEvalEventSource = es;

    es.addEventListener('eval-serving', (ev) => {
      const msg = JSON.parse(ev.data);
      appendLog(evalEventLogEl, `Serving patched workspace at ${msg.servedUrl}`);
    });
    es.addEventListener('eval-auditing', () => {
      appendLog(evalEventLogEl, 'Re-running Auditor...');
    });
    es.addEventListener('eval-simulating', () => {
      appendLog(evalEventLogEl, 'Re-running Simulator...');
    });
    es.addEventListener('eval-finished', (ev) => {
      const msg = JSON.parse(ev.data);
      renderEvaluationReport(msg.report);
      const variant =
        msg.status === 'improved' ? 'ok' : msg.status === 'regressed' || msg.status === 'failed' ? 'err' : 'warn';
      setBadge(evalStatusBadge, `Eval ${msg.status}`, variant);
      runEvalBtn.disabled = false;
      appendLog(evalEventLogEl, `Evaluation finished (${msg.status})`);
      es.close();
      activeEvalEventSource = null;
    });
    es.onerror = () => {
      if (evalStatusBadge.textContent === 'Evaluating…') {
        setBadge(evalStatusBadge, 'Eval Disconnected', 'warn');
        runEvalBtn.disabled = false;
      }
      es.close();
    };
  } catch (err) {
    setBadge(evalStatusBadge, 'Eval Failed', 'err');
    runEvalBtn.disabled = false;
    appendLog(evalEventLogEl, `Failed: ${err.message}`);
  }
});


// --- Path Picker & Standalone Shield Cybersecurity UI ---
const pickAgentsBtn = document.getElementById('pick-agents-btn');
const pickShieldBtn = document.getElementById('pick-shield-btn');
const agentsExperience = document.getElementById('agents-experience');
const shieldExperience = document.getElementById('shield-experience');

function selectExperiencePath(pathName) {
  const isAgents = pathName === 'agents';
  pickAgentsBtn.classList.toggle('active', isAgents);
  pickAgentsBtn.setAttribute('aria-pressed', String(isAgents));
  agentsExperience.classList.toggle('hidden', !isAgents);

  pickShieldBtn.classList.toggle('active', !isAgents);
  pickShieldBtn.setAttribute('aria-pressed', String(!isAgents));
  shieldExperience.classList.toggle('hidden', isAgents);
}

pickAgentsBtn.addEventListener('click', () => selectExperiencePath('agents'));
pickShieldBtn.addEventListener('click', () => selectExperiencePath('shield'));

const shieldForm = document.getElementById('shield-form');
const shieldInputMode = document.getElementById('shield-input-mode');
const shieldPasteWrap = document.getElementById('shield-paste-wrap');
const shieldPathWrap = document.getElementById('shield-path-wrap');
const shieldRunWrap = document.getElementById('shield-run-wrap');
const shieldPatchText = document.getElementById('shield-patch-text');
const shieldPatchesPath = document.getElementById('shield-patches-path');
const shieldFromRun = document.getElementById('shield-from-run');
const shieldStatusBadge = document.getElementById('shield-status-badge');
const shieldRunBtn = document.getElementById('shield-run-btn');
const shieldExportBtn = document.getElementById('shield-export-btn');
const shieldResultsEl = document.getElementById('shield-results');

let currentShieldReport = null;

shieldInputMode.addEventListener('change', () => {
  const mode = shieldInputMode.value;
  shieldPasteWrap.classList.toggle('hidden', mode !== 'paste');
  shieldPathWrap.classList.toggle('hidden', mode !== 'path');
  shieldRunWrap.classList.toggle('hidden', mode !== 'from-run');
});

document.getElementById('shield-sample-safe').addEventListener('click', () => {
  shieldInputMode.value = 'paste';
  shieldInputMode.dispatchEvent(new Event('change'));
  shieldPatchText.value = [
    '--- a/src/components/CheckoutForm.tsx',
    '+++ b/src/components/CheckoutForm.tsx',
    '@@ -10,1 +10,2 @@',
    '-      <input id="coupon" name="coupon" type="text" />',
    '+      <label htmlFor="coupon">Coupon code</label>',
    '+      <input id="coupon" name="coupon" type="text" />',
  ].join('\n');
});

document.getElementById('shield-sample-bad').addEventListener('click', () => {
  shieldInputMode.value = 'paste';
  shieldInputMode.dispatchEvent(new Event('change'));
  shieldPatchText.value = [
    '--- a/.env',
    '+++ b/.env',
    '+API_KEY=sk-testsecretvalue1234567890',
    '--- a/src/widget.ts',
    '+++ b/src/widget.ts',
    '+el.innerHTML = userInput;',
    '+eval(payload);',
  ].join('\n');
});

shieldExportBtn.addEventListener('click', () => {
  if (!currentShieldReport) return;
  const blob = new Blob([JSON.stringify(currentShieldReport, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${currentShieldReport.scanId}-s1-patch-gate.json`;
  a.click();
  URL.revokeObjectURL(url);
});

function renderShieldResults(report, auditVerification) {
  currentShieldReport = report;
  shieldExportBtn.disabled = false;

  document.getElementById('shield-kpi-decision').textContent = report.overallDecision.toUpperCase();
  document.getElementById('shield-kpi-total').textContent = String(report.summary.totalPatches);
  document.getElementById('shield-kpi-approved').textContent = String(report.summary.approved);
  document.getElementById('shield-kpi-review').textContent = String(report.summary.review);
  document.getElementById('shield-kpi-blocked').textContent = String(report.summary.blocked);
  document.getElementById('shield-kpi-auditlog').textContent = auditVerification?.valid ? 'Verified' : 'Tampered';

  const badgeVariant =
    report.overallDecision === 'approve' ? 'ok' : report.overallDecision === 'review' ? 'warn' : 'err';
  setBadge(shieldStatusBadge, `Gate: ${report.overallDecision}`, badgeVariant);

  clearElement(shieldResultsEl);
  if (report.patches.length === 0) {
    shieldResultsEl.appendChild(makeEl('p', 'muted', 'No .patch or .diff files were found in the selected source.'));
    return;
  }

  for (const patch of report.patches) {
    const card = makeEl('div', 'subcard');
    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.gap = '0.5rem';

    header.appendChild(makeEl('strong', '', `${patch.patchFile} (${patch.targetFiles.join(', ') || 'unknown file'})`));
    const pVariant = patch.decision === 'approve' ? 'badge-ok' : patch.decision === 'review' ? 'badge-warn' : 'badge-err';
    header.appendChild(makeEl('span', `badge ${pVariant}`, patch.decision));
    card.appendChild(header);

    card.appendChild(
      makeEl('p', 'muted', `Changed lines: ${patch.changedLines} (+${patch.addedLines} / -${patch.removedLines})`)
    );

    if (patch.findings.length === 0) {
      card.appendChild(makeEl('p', 'muted', 'No security issues matched. Patch is safe to review/apply.'));
    } else {
      const ul = makeEl('ul', 'simple-list');
      for (const f of patch.findings) {
        const li = document.createElement('li');
        li.textContent = `[${f.decision.toUpperCase()}] ${f.ruleId} (${f.targetFile}:${f.lineNumber}) — ${f.reason} | ${f.matchedLine}`;
        ul.appendChild(li);
      }
      card.appendChild(ul);
    }
    shieldResultsEl.appendChild(card);
  }
}

shieldForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  shieldRunBtn.disabled = true;
  shieldExportBtn.disabled = true;
  setBadge(shieldStatusBadge, 'Scanning…', 'running');

  const mode = shieldInputMode.value;
  const payload = {};
  if (mode === 'paste') {
    payload.patchContent = shieldPatchText.value;
    payload.patchName = 'pasted.patch';
  } else if (mode === 'path') {
    payload.patchesPath = shieldPatchesPath.value.trim();
  } else {
    payload.fromRunId = shieldFromRun.value.trim();
  }

  try {
    const res = await fetch('/api/shield/patch-gate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Patch gate failed');
    renderShieldResults(data.report, data.auditLogVerification);
  } catch (err) {
    setBadge(shieldStatusBadge, 'Error', 'err');
    clearElement(shieldResultsEl);
    shieldResultsEl.appendChild(makeEl('p', 'muted', `Error: ${err.message}`));
  } finally {
    shieldRunBtn.disabled = false;
  }
});
