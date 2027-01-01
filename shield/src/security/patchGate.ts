import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PatchGateReportSchema,
  type LoadedPatchFile,
  type PatchDecision,
  type PatchEvaluation,
  type PatchFinding,
  type PatchGateReport,
} from '../types/schemas.js';
import {
  loadFromAgentRun,
  loadPatchFilesFromPath,
  resolveSafeChildDir,
} from '../core/inputLoader.js';
import { redactData, redactString } from '../core/redact.js';
import { TamperEvidentAuditLog } from '../core/auditLog.js';

export interface RunPatchGateOptions {
  scanId?: string;
  runsDir?: string;
  patchesPath?: string;
  fromRunId?: string;
  agentRunsDir?: string;
  patches?: LoadedPatchFile[];
  oversizedThreshold?: number;
}

interface RuleDef {
  ruleId: string;
  decision: 'block' | 'review';
  pattern: RegExp;
  reason: string;
}

const ADDED_LINE_RULES: readonly RuleDef[] = [
  {
    ruleId: 'block-dangerously-set-inner-html',
    decision: 'block',
    pattern: /\bdangerouslySetInnerHTML\b/,
    reason: 'Uses dangerouslySetInnerHTML, introducing XSS risk.',
  },
  {
    ruleId: 'block-inner-html-assignment',
    decision: 'block',
    pattern: /\b(?:innerHTML|outerHTML)\s*=/,
    reason: 'Direct innerHTML/outerHTML assignment introduces DOM XSS risk.',
  },
  {
    ruleId: 'block-document-write',
    decision: 'block',
    pattern: /\bdocument\.write\s*\(/,
    reason: 'Uses document.write(), which is unsafe and enables XSS.',
  },
  {
    ruleId: 'block-eval-or-function',
    decision: 'block',
    pattern: /\b(?:eval\s*\(|new\s+Function\s*\()/,
    reason: 'Dynamic code execution via eval() or new Function() is blocked.',
  },
  {
    ruleId: 'block-child-process',
    decision: 'block',
    pattern: /\bchild_process\b/,
    reason: 'Imports or references child_process, which enables command execution.',
  },
  {
    ruleId: 'block-javascript-url',
    decision: 'block',
    pattern: /javascript\s*:/i,
    reason: 'Contains a javascript: URI scheme.',
  },
  {
    ruleId: 'block-inline-event-handler',
    decision: 'block',
    pattern: /\bon(?:click|error|load|mouseover|focus|input|submit)\s*=/i,
    reason: 'Adds inline HTML event handler attribute.',
  },
  {
    ruleId: 'block-script-tag',
    decision: 'block',
    pattern: /<script\b/i,
    reason: 'Injects a <script> tag in patch.',
  },
  {
    ruleId: 'block-tls-bypass',
    decision: 'block',
    pattern: /(?:NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|rejectUnauthorized\s*:\s*false)/,
    reason: 'Disables TLS certificate verification.',
  },
  {
    ruleId: 'review-external-url',
    decision: 'review',
    pattern: /https?:\/\/[^\s"'<>]+/i,
    reason: 'Introduces an external HTTP/HTTPS URL that should be reviewed.',
  },
  {
    ruleId: 'review-suspicious-a11y-attr',
    decision: 'review',
    pattern: /(?:tabindex\s*=\s*["']?[1-9]\d*|aria-hidden\s*=\s*["']true["'])/i,
    reason: 'Modifies positive tabindex or aria-hidden="true", which requires manual review.',
  },
];

const SENSITIVE_FILE_PATTERNS: readonly RegExp[] = [
  /(?:^|\/)\.env(?:\.|$)/i,
  /(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i,
  /(?:^|\/).*\.(?:pem|key|p12|pfx)$/i,
  /(?:^|\/)(?:id_rsa|id_ed25519)$/i,
  /(?:^|\/)(?:auth|payment|secrets?)\.(?:config|json|ts|js|ya?ml)$/i,
];

function normalizeDiffPath(rawPath: string): string {
  return rawPath.trim().replace(/^a\//, '').replace(/^b\//, '');
}

function isTraversalOrAbsolute(filePath: string): boolean {
  if (!filePath || filePath === '/dev/null') return false;
  if (filePath.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(filePath)) return true;
  const parts = filePath.split(/[/\\]/);
  return parts.includes('..');
}

function isSensitiveFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return SENSITIVE_FILE_PATTERNS.some((re) => re.test(normalized));
}

export function evaluatePatchContent(
  patchFile: string,
  content: string,
  oversizedThreshold = 30
): PatchEvaluation {
  const lines = content.split(/\r?\n/);
  const targetFiles = new Set<string>();
  const findings: PatchFinding[] = [];

  let currentTarget = patchFile;
  let addedLines = 0;
  let removedLines = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const lineNumber = idx + 1;

    if (line.startsWith('+++ ')) {
      const candidate = normalizeDiffPath(line.slice(4));
      if (candidate && candidate !== '/dev/null') {
        currentTarget = candidate;
        targetFiles.add(candidate);

        if (isTraversalOrAbsolute(candidate)) {
          findings.push({
            ruleId: 'block-path-traversal',
            decision: 'block',
            targetFile: candidate,
            lineNumber,
            matchedLine: redactString(line).value,
            reason: `Target path "${candidate}" uses path traversal or an absolute path.`,
          });
        } else if (isSensitiveFile(candidate)) {
          findings.push({
            ruleId: 'block-sensitive-file',
            decision: 'block',
            targetFile: candidate,
            lineNumber,
            matchedLine: redactString(line).value,
            reason: `Patch modifies sensitive file "${candidate}".`,
          });
        }
      }
      continue;
    }

    if (line.startsWith('--- ') || line.startsWith('@@') || line.startsWith('diff --git')) {
      continue;
    }

    if (line.startsWith('+')) {
      addedLines++;
      const addedText = line.slice(1);
      for (const rule of ADDED_LINE_RULES) {
        if (rule.pattern.test(addedText)) {
          findings.push({
            ruleId: rule.ruleId,
            decision: rule.decision,
            targetFile: currentTarget,
            lineNumber,
            matchedLine: redactString(addedText).value.slice(0, 240),
            reason: rule.reason,
          });
        }
      }
    } else if (line.startsWith('-')) {
      removedLines++;
    }
  }

  const changedLines = addedLines + removedLines;
  if (changedLines > oversizedThreshold) {
    findings.push({
      ruleId: 'review-oversized-diff',
      decision: 'review',
      targetFile: currentTarget,
      lineNumber: 1,
      matchedLine: `${changedLines} changed lines (+${addedLines} / -${removedLines})`,
      reason: `Diff modifies ${changedLines} lines (threshold: ${oversizedThreshold}).`,
    });
  }

  const hasBlock = findings.some((f) => f.decision === 'block');
  const hasReview = findings.some((f) => f.decision === 'review');
  const decision: PatchDecision = hasBlock ? 'block' : hasReview ? 'review' : 'approve';

  return {
    patchFile,
    targetFiles: Array.from(targetFiles),
    changedLines,
    addedLines,
    removedLines,
    decision,
    findings,
  };
}

export async function runPatchGate(options: RunPatchGateOptions): Promise<PatchGateReport> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const scanId = options.scanId ?? `scan-${Date.now()}`;
  const scanDir = resolveSafeChildDir(runsDir, scanId);
  await fs.mkdir(scanDir, { recursive: true });

  let source: PatchGateReport['source'] = 'direct';
  let loadedPatches: LoadedPatchFile[];

  if (options.patches) {
    loadedPatches = options.patches;
  } else if (options.fromRunId) {
    source = 'from-run';
    const imported = await loadFromAgentRun(options.fromRunId, options.agentRunsDir);
    loadedPatches = imported.patches;
  } else if (options.patchesPath) {
    loadedPatches = await loadPatchFilesFromPath(options.patchesPath);
  } else {
    throw new Error('Provide patchesPath, fromRunId, or patches to runPatchGate.');
  }

  const evaluations = loadedPatches.map((p) =>
    evaluatePatchContent(p.filePath, p.content, options.oversizedThreshold ?? 30)
  );

  const approved = evaluations.filter((p) => p.decision === 'approve').length;
  const review = evaluations.filter((p) => p.decision === 'review').length;
  const blocked = evaluations.filter((p) => p.decision === 'block').length;
  const overallDecision: PatchDecision =
    blocked > 0 ? 'block' : review > 0 ? 'review' : 'approve';

  const rawReport: PatchGateReport = {
    schemaVersion: '1.0',
    scanId,
    generatedAt: new Date().toISOString(),
    source,
    summary: {
      totalPatches: evaluations.length,
      approved,
      review,
      blocked,
    },
    overallDecision,
    patches: evaluations,
  };

  const redacted = redactData(rawReport).value;
  const report = PatchGateReportSchema.parse(redacted);

  const outPath = path.join(scanDir, 's1-patch-gate.json');
  await fs.writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');

  const auditLog = new TamperEvidentAuditLog(path.join(scanDir, 'audit.jsonl'));
  await auditLog.append('patch-gate', {
    scanId,
    source,
    summary: report.summary,
    overallDecision: report.overallDecision,
  });

  return report;
}
