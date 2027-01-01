import fs from 'node:fs/promises';
import path from 'node:path';
import {
  FinalSecurityReportSchema,
  type FinalSecurityReport,
  type InjectionReport,
  type PatchGateReport,
  type SecurityAuditReport,
} from '../types/schemas.js';
import { resolveSafeChildDir } from '../core/inputLoader.js';
import { redactData } from '../core/redact.js';
import { TamperEvidentAuditLog, verifyAuditLog } from '../core/auditLog.js';

const FINAL_DISCLAIMER =
  'Automated cybersecurity checks, patch gates, and prompt-injection scans reduce risk but do not guarantee complete security. Manual security review is still required.';

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSarif(report: FinalSecurityReport) {
  const rules = new Map<string, { id: string; shortDescription: { text: string } }>();
  const results: Array<{
    ruleId: string;
    level: 'error' | 'warning' | 'note';
    message: { text: string };
    locations?: Array<{
      physicalLocation: { artifactLocation: { uri: string }; region?: { startLine: number } };
    }>;
  }> = [];

  for (const patch of report.patchGate?.patches ?? []) {
    for (const f of patch.findings) {
      rules.set(f.ruleId, { id: f.ruleId, shortDescription: { text: f.reason } });
      results.push({
        ruleId: f.ruleId,
        level: f.decision === 'block' ? 'error' : 'warning',
        message: { text: `${f.reason} (${f.matchedLine})` },
        locations: [
          {
            physicalLocation: {
              artifactLocation: { uri: f.targetFile || patch.patchFile },
              region: { startLine: Math.max(1, f.lineNumber || 1) },
            },
          },
        ],
      });
    }
  }

  for (const f of report.securityAudit?.findings ?? []) {
    rules.set(f.ruleId, { id: f.ruleId, shortDescription: { text: f.title } });
    results.push({
      ruleId: f.ruleId,
      level:
        f.severity === 'critical' || f.severity === 'high'
          ? 'error'
          : f.severity === 'medium'
            ? 'warning'
            : 'note',
      message: { text: `${f.title} — ${f.evidence}` },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: f.url },
          },
        },
      ],
    });
  }

  for (const f of report.injectionReport?.findings ?? []) {
    rules.set(f.ruleId, { id: f.ruleId, shortDescription: { text: f.reason } });
    results.push({
      ruleId: f.ruleId,
      level: f.risk === 'high-risk' ? 'error' : 'warning',
      message: { text: `${f.reason} (${f.evidence})` },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: f.sourceLabel },
          },
        },
      ],
    });
  }

  return {
    $schema: 'https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'Shield Cybersecurity Pipeline',
            version: '0.1.0',
            rules: Array.from(rules.values()),
          },
        },
        results,
      },
    ],
  };
}

function buildMarkdown(report: FinalSecurityReport): string {
  const lines: string[] = [
    `# Shield Cybersecurity Report — \`${report.scanId}\``,
    '',
    `- **Overall Status**: \`${report.overallStatus}\``,
    `- **Audit Log Integrity**: ${report.auditLogIntegrity.valid ? 'Verified' : 'TAMPERED'} (${report.auditLogIntegrity.checked} entries)`,
    `- **Generated At**: ${report.generatedAt}`,
    '',
  ];

  if (report.patchGate) {
    lines.push(
      '## Patch Security Gate',
      `- Decision: \`${report.patchGate.overallDecision}\` (approved: ${report.patchGate.summary.approved}, review: ${report.patchGate.summary.review}, blocked: ${report.patchGate.summary.blocked})`,
      ''
    );
    for (const p of report.patchGate.patches) {
      lines.push(`- **${p.patchFile}** → \`${p.decision}\` (${p.findings.length} finding(s))`);
    }
    lines.push('');
  }

  if (report.securityAudit) {
    lines.push(
      '## Web Security Findings',
      `- URLs scanned: ${report.securityAudit.urlsScanned}/${report.securityAudit.urlsPlanned}`,
      `- Findings: ${report.securityAudit.summary.totalFindings}`,
      ''
    );
    for (const f of report.securityAudit.findings) {
      lines.push(`- **[${f.severity}] \`${f.ruleId}\`** — ${f.title} (${f.url})`);
    }
    lines.push('');
  }

  if (report.injectionReport) {
    lines.push(
      '## Prompt-Injection Warnings',
      `- Overall Risk: \`${report.injectionReport.overallRisk}\` (high-risk: ${report.injectionReport.summary.highRisk}, suspicious: ${report.injectionReport.summary.suspicious})`,
      ''
    );
    for (const f of report.injectionReport.findings) {
      lines.push(`- **[${f.risk}] \`${f.ruleId}\`** (${f.sourceLabel}) — ${f.reason}`);
    }
    lines.push('');
  }

  lines.push(`> ${report.disclaimer}`, '');
  return lines.join('\n');
}

function buildHtml(report: FinalSecurityReport): string {
  const integrityBadge = report.auditLogIntegrity.valid
    ? '<span class="ok">VERIFIED</span>'
    : '<span class="err">TAMPERED</span>';

  const patchRows = (report.patchGate?.patches ?? [])
    .map(
      (p) =>
        `<tr><td>${escapeHtml(p.patchFile)}</td><td>${escapeHtml(p.decision)}</td><td>${p.findings.length}</td><td>${escapeHtml(p.findings.map((f) => `${f.ruleId}: ${f.matchedLine}`).join(' | ') || 'clean')}</td></tr>`
    )
    .join('\n');

  const secRows = (report.securityAudit?.findings ?? [])
    .map(
      (f) =>
        `<tr><td>${escapeHtml(f.severity)}</td><td>${escapeHtml(f.ruleId)}</td><td>${escapeHtml(f.title)}</td><td><code>${escapeHtml(f.evidence)}</code></td></tr>`
    )
    .join('\n');

  const injRows = (report.injectionReport?.findings ?? [])
    .map(
      (f) =>
        `<tr><td>${escapeHtml(f.risk)}</td><td>${escapeHtml(f.category)}</td><td>${escapeHtml(f.sourceLabel)}</td><td><code>${escapeHtml(f.evidence)}</code></td></tr>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Shield Security Report — ${escapeHtml(report.scanId)}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 2rem; line-height: 1.5; }
  h1, h2 { color: #f8fafc; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 1rem 1.25rem; margin-bottom: 1rem; }
  .ok { color: #34d399; font-weight: 700; }
  .err { color: #f87171; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; margin-top: 0.5rem; font-size: 0.9rem; }
  th, td { text-align: left; padding: 0.5rem; border-bottom: 1px solid #334155; vertical-align: top; }
  code { background: #0f172a; padding: 0.15rem 0.35rem; border-radius: 4px; word-break: break-word; }
</style>
</head>
<body>
  <h1>Shield Cybersecurity Report — ${escapeHtml(report.scanId)}</h1>
  <div class="card">
    <p><strong>Overall Status:</strong> ${escapeHtml(report.overallStatus)}</p>
    <p><strong>Audit Log Integrity:</strong> ${integrityBadge} (${report.auditLogIntegrity.checked} entries)</p>
    <p><em>${escapeHtml(report.disclaimer)}</em></p>
  </div>
  <div class="card">
    <h2>Patch Security Gate</h2>
    ${patchRows ? `<table><thead><tr><th>Patch</th><th>Decision</th><th>Findings</th><th>Details</th></tr></thead><tbody>${patchRows}</tbody></table>` : '<p>No patches evaluated.</p>'}
  </div>
  <div class="card">
    <h2>Web Security Findings</h2>
    ${secRows ? `<table><thead><tr><th>Severity</th><th>Rule</th><th>Title</th><th>Evidence</th></tr></thead><tbody>${secRows}</tbody></table>` : '<p>No web security findings.</p>'}
  </div>
  <div class="card">
    <h2>Prompt-Injection Warnings</h2>
    ${injRows ? `<table><thead><tr><th>Risk</th><th>Category</th><th>Source</th><th>Evidence</th></tr></thead><tbody>${injRows}</tbody></table>` : '<p>No prompt-injection warnings.</p>'}
  </div>
</body>
</html>`;
}

export interface GenerateSecurityReportOptions {
  scanId: string;
  runsDir?: string;
  patchGate?: PatchGateReport | null;
  securityAudit?: SecurityAuditReport | null;
  injectionReport?: InjectionReport | null;
}

/**
 * Generates s4-security-report.json, security-report.md, escaped security-report.html,
 * and security-report.sarif, including live audit-log hash-chain verification.
 */
export async function generateSecurityReport(
  options: GenerateSecurityReportOptions
): Promise<FinalSecurityReport> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const scanDir = resolveSafeChildDir(runsDir, options.scanId);
  await fs.mkdir(scanDir, { recursive: true });

  const logPath = path.join(scanDir, 'audit.jsonl');
  const auditLog = new TamperEvidentAuditLog(logPath);
  await auditLog.append('final-report-generated', { scanId: options.scanId });
  const integrity = await verifyAuditLog(logPath);

  const hasBlock =
    !integrity.valid ||
    options.patchGate?.overallDecision === 'block' ||
    options.injectionReport?.overallRisk === 'high-risk' ||
    (options.securityAudit?.summary.bySeverity.critical ?? 0) > 0 ||
    (options.securityAudit?.summary.bySeverity.high ?? 0) > 0;

  const hasWarn =
    options.patchGate?.overallDecision === 'review' ||
    options.injectionReport?.overallRisk === 'suspicious' ||
    (options.securityAudit?.summary.totalFindings ?? 0) > 0;

  const overallStatus: FinalSecurityReport['overallStatus'] = hasBlock
    ? 'block'
    : hasWarn
      ? 'warn'
      : 'pass';

  const report = redactData(
    FinalSecurityReportSchema.parse({
      schemaVersion: '1.0',
      scanId: options.scanId,
      generatedAt: new Date().toISOString(),
      overallStatus,
      auditLogIntegrity: integrity,
      patchGate: options.patchGate ?? null,
      securityAudit: options.securityAudit ?? null,
      injectionReport: options.injectionReport ?? null,
      exports: {
        json: 's4-security-report.json',
        markdown: 'security-report.md',
        html: 'security-report.html',
        sarif: 'security-report.sarif',
      },
      disclaimer: FINAL_DISCLAIMER,
    })
  ).value;

  await fs.writeFile(
    path.join(scanDir, 's4-security-report.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );
  await fs.writeFile(path.join(scanDir, 'security-report.md'), buildMarkdown(report), 'utf8');
  await fs.writeFile(path.join(scanDir, 'security-report.html'), buildHtml(report), 'utf8');
  await fs.writeFile(
    path.join(scanDir, 'security-report.sarif'),
    JSON.stringify(buildSarif(report), null, 2),
    'utf8'
  );

  return report;
}
