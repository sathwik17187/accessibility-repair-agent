const form = document.getElementById('scan-form');
const urlsInput = document.getElementById('target-urls');
const patchesInput = document.getElementById('patches-path');
const fromRunSelect = document.getElementById('from-run-select');
const injectionInput = document.getElementById('injection-text');
const runBtn = document.getElementById('run-scan-btn');
const formError = document.getElementById('form-error');

const scanBadge = document.getElementById('scan-status-badge');
const logBadge = document.getElementById('log-integrity-badge');

const kpiOverall = document.getElementById('kpi-overall');
const kpiPatches = document.getElementById('kpi-patches');
const kpiSecurity = document.getElementById('kpi-security');
const kpiInjection = document.getElementById('kpi-injection');
const kpiLogCount = document.getElementById('kpi-log-count');

const overviewDetail = document.getElementById('overview-integrity-detail');
const scansList = document.getElementById('scans-list');
const patchesContainer = document.getElementById('patches-container');
const securityContainer = document.getElementById('security-container');
const injectionContainer = document.getElementById('injection-container');

const expButtons = {
  json: document.getElementById('exp-json'),
  md: document.getElementById('exp-md'),
  html: document.getElementById('exp-html'),
  sarif: document.getElementById('exp-sarif'),
};

let activeScanId = null;

function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

function make(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function setBadge(el, text, variant) {
  el.textContent = text;
  el.className = `badge badge-${variant}`;
}

function statusVariant(status) {
  if (status === 'block' || status === 'high-risk' || status === 'critical' || status === 'high') return 'err';
  if (status === 'warn' || status === 'review' || status === 'suspicious' || status === 'medium') return 'warn';
  return 'ok';
}

function activateTab(tabBtn) {
  const tabs = Array.from(document.querySelectorAll('.tabs [role="tab"]'));
  tabs.forEach((b) => {
    const active = b === tabBtn;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
    const panel = document.getElementById(b.getAttribute('aria-controls'));
    if (panel) panel.classList.toggle('hidden', !active);
  });
}

const tabs = Array.from(document.querySelectorAll('.tabs [role="tab"]'));
tabs.forEach((tab, idx) => {
  tab.addEventListener('click', () => activateTab(tab));
  tab.addEventListener('keydown', (ev) => {
    let next = -1;
    if (ev.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (ev.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = tabs.length - 1;
    if (next >= 0) {
      ev.preventDefault();
      tabs[next].focus();
      activateTab(tabs[next]);
    }
  });
});

function renderReport(report) {
  activeScanId = report.scanId;
  Object.values(expButtons).forEach((b) => { b.disabled = false; });

  setBadge(scanBadge, `Status: ${report.overallStatus}`, statusVariant(report.overallStatus));
  setBadge(
    logBadge,
    report.auditLogIntegrity.valid ? 'Log: Verified' : 'Log: TAMPERED',
    report.auditLogIntegrity.valid ? 'ok' : 'err'
  );

  kpiOverall.textContent = report.overallStatus;
  kpiPatches.textContent = String(report.patchGate?.summary.totalPatches ?? 0);
  kpiSecurity.textContent = String(report.securityAudit?.summary.totalFindings ?? 0);
  kpiInjection.textContent = report.injectionReport?.overallRisk ?? '—';
  kpiLogCount.textContent = String(report.auditLogIntegrity.checked);

  overviewDetail.textContent = report.auditLogIntegrity.valid
    ? `Scan ${report.scanId}: hash chain verified across ${report.auditLogIntegrity.checked} entries.`
    : `WARNING — Scan ${report.scanId}: audit log tampered at index ${report.auditLogIntegrity.brokenAtIndex}: ${report.auditLogIntegrity.reason}`;

  // Patches table (100% textContent)
  clear(patchesContainer);
  const patches = report.patchGate?.patches ?? [];
  if (patches.length === 0) {
    patchesContainer.appendChild(make('p', 'muted', 'No patches evaluated in this scan.'));
  } else {
    const table = make('table');
    const thead = make('thead');
    const hr = make('tr');
    ['Patch File', 'Decision', 'Changed Lines', 'Findings'].forEach((h) => hr.appendChild(make('th', '', h)));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = make('tbody');
    for (const p of patches) {
      const tr = make('tr');
      const dTd = make('td');
      dTd.appendChild(make('span', `badge badge-${statusVariant(p.decision)}`, p.decision));
      const fTd = make('td');
      if (p.findings.length === 0) {
        fTd.textContent = 'clean';
      } else {
        for (const f of p.findings) {
          const line = make('div');
          line.appendChild(make('code', '', `${f.ruleId}`));
          line.appendChild(document.createTextNode(` — ${f.reason} `));
          line.appendChild(make('code', '', f.matchedLine));
          fTd.appendChild(line);
        }
      }
      tr.append(make('td', '', p.patchFile), dTd, make('td', '', p.changedLines), fTd);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    patchesContainer.appendChild(table);
  }

  // Security findings table (100% textContent)
  clear(securityContainer);
  const secFindings = report.securityAudit?.findings ?? [];
  if (secFindings.length === 0) {
    securityContainer.appendChild(make('p', 'muted', 'No web security findings recorded in this scan.'));
  } else {
    const table = make('table');
    const thead = make('thead');
    const hr = make('tr');
    ['Severity', 'Rule', 'Title', 'Evidence', 'Remediation'].forEach((h) => hr.appendChild(make('th', '', h)));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = make('tbody');
    for (const f of secFindings) {
      const tr = make('tr');
      const sTd = make('td');
      sTd.appendChild(make('span', `badge badge-${statusVariant(f.severity)}`, f.severity));
      const eTd = make('td');
      eTd.appendChild(make('code', '', f.evidence));
      tr.append(sTd, make('td', '', f.ruleId), make('td', '', f.title), eTd, make('td', '', f.remediation));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    securityContainer.appendChild(table);
  }

  // Injection findings table (100% textContent)
  clear(injectionContainer);
  const injFindings = report.injectionReport?.findings ?? [];
  if (injFindings.length === 0) {
    injectionContainer.appendChild(make('p', 'muted', 'No prompt-injection warnings detected.'));
  } else {
    const table = make('table');
    const thead = make('thead');
    const hr = make('tr');
    ['Risk', 'Category', 'Source', 'Evidence', 'Reason'].forEach((h) => hr.appendChild(make('th', '', h)));
    thead.appendChild(hr);
    table.appendChild(thead);
    const tbody = make('tbody');
    for (const f of injFindings) {
      const tr = make('tr');
      const rTd = make('td');
      rTd.appendChild(make('span', `badge badge-${statusVariant(f.risk)}`, f.risk));
      const eTd = make('td');
      eTd.appendChild(make('code', '', f.evidence));
      tr.append(rTd, make('td', '', f.category), make('td', '', f.sourceLabel), eTd, make('td', '', f.reason));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    injectionContainer.appendChild(table);
  }
}

async function loadAgentRunsDropdown() {
  try {
    const res = await fetch('/api/shield/agent-runs');
    if (!res.ok) return;
    const data = await res.json();
    clear(fromRunSelect);
    const none = make('option', '', 'None (direct input only)');
    none.value = '';
    fromRunSelect.appendChild(none);
    for (const id of data.runs || []) {
      const opt = make('option', '', id);
      opt.value = id;
      fromRunSelect.appendChild(opt);
    }
  } catch {
    // ignore optional bridge error
  }
}

async function loadSavedScans() {
  try {
    const res = await fetch('/api/shield/scans');
    if (!res.ok) return;
    const data = await res.json();
    clear(scansList);
    if (!data.scans || data.scans.length === 0) {
      scansList.appendChild(make('li', 'muted', 'No saved Shield scans yet.'));
      return;
    }
    for (const s of data.scans) {
      const li = make('li');
      const btn = make('button', 'scan-item');
      btn.type = 'button';
      const left = make('span', '', `${s.scanId} — ${s.generatedAt}`);
      const right = make('span');
      right.appendChild(make('span', `badge badge-${statusVariant(s.overallStatus)}`, s.overallStatus));
      right.appendChild(document.createTextNode(' '));
      right.appendChild(
        make('span', `badge badge-${s.validLog ? 'ok' : 'err'}`, s.validLog ? 'Log OK' : 'TAMPERED')
      );
      btn.append(left, right);
      btn.addEventListener('click', async () => {
        const dRes = await fetch(`/api/shield/scans/${encodeURIComponent(s.scanId)}`);
        if (!dRes.ok) return;
        const dData = await dRes.json();
        renderReport(dData.report);
      });
      li.appendChild(btn);
      scansList.appendChild(li);
    }
  } catch {
    // ignore
  }
}

Object.entries(expButtons).forEach(([fmt, btn]) => {
  btn.addEventListener('click', () => {
    if (!activeScanId) return;
    window.location.href = `/api/shield/scans/${encodeURIComponent(activeScanId)}/export/${fmt}`;
  });
});

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  formError.textContent = '';

  const urls = urlsInput.value
    .split(/\r?\n/)
    .map((u) => u.trim())
    .filter(Boolean);
  const patchesPath = patchesInput.value.trim();
  const fromRunId = fromRunSelect.value;
  const injectionText = injectionInput.value.trim();

  if (urls.length === 0 && !patchesPath && !fromRunId && !injectionText) {
    formError.textContent = 'Enter at least one URL, patch path, run import, or injection snippet.';
    return;
  }

  runBtn.disabled = true;
  setBadge(scanBadge, 'Scanning…', 'idle');

  try {
    const res = await fetch('/api/shield/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        urls,
        ...(patchesPath ? { patchesPath } : {}),
        ...(fromRunId ? { fromRunId } : {}),
        ...(injectionText ? { injectionText } : {}),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    renderReport(data.report);
    await loadSavedScans();
  } catch (err) {
    formError.textContent = err.message;
    setBadge(scanBadge, 'Failed', 'err');
  } finally {
    runBtn.disabled = false;
  }
});

void loadAgentRunsDropdown();
void loadSavedScans();
