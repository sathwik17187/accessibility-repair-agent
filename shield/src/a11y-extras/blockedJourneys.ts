import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { loadFromAgentRun, resolveSafeChildDir } from '../core/inputLoader.js';
import { redactData, redactString } from '../core/redact.js';
import { TamperEvidentAuditLog } from '../core/auditLog.js';
import type { DeepA11yReport } from './deepA11y.js';

export const JourneyStatusSchema = z.enum(['blocked', 'degraded', 'clear']);
export type JourneyStatus = z.infer<typeof JourneyStatusSchema>;

export const AffectedUserGroupSchema = z.enum([
  'keyboard-only',
  'screen-reader',
  'low-vision',
  'mobile-zoom',
]);
export type AffectedUserGroup = z.infer<typeof AffectedUserGroupSchema>;

export const JourneyAssessmentSchema = z.object({
  id: z.string(),
  routeUrl: z.string(),
  routePath: z.string(),
  type: z.string(),
  description: z.string(),
  status: JourneyStatusSchema,
  affectedUsers: z.array(AffectedUserGroupSchema),
  blockingStep: z.string().nullable(),
  linkedFindingIds: z.array(z.string()),
  reasons: z.array(z.string()),
});
export type JourneyAssessment = z.infer<typeof JourneyAssessmentSchema>;

export const BlockedJourneysReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  sourceRunId: z.string().nullable(),
  summary: z.object({
    totalJourneys: z.number().int().min(0),
    blocked: z.number().int().min(0),
    degraded: z.number().int().min(0),
    clear: z.number().int().min(0),
  }),
  journeys: z.array(JourneyAssessmentSchema),
  disclaimer: z.string(),
});
export type BlockedJourneysReport = z.infer<typeof BlockedJourneysReportSchema>;

const DISCLAIMER =
  'A "clear" journey means no automated blockers were detected for that recorded path; manual keyboard and screen-reader walkthroughs are still required.';

interface SimpleManifest {
  routes?: Array<{ url: string; path?: string }>;
  interactionPaths?: Array<{
    id: string;
    routeUrl: string;
    type: string;
    description: string;
    steps: string[];
  }>;
}

interface SimpleAuditFinding {
  id: string;
  routeUrl: string;
  ruleId: string;
  status: string;
  severity: string;
  selector: string;
  title: string;
}

interface SimpleSimIssue {
  id: string;
  routeUrl: string;
  category: string;
  severity: string;
  selector: string;
  title: string;
}

function routePathOf(rawUrl: string): string {
  try {
    const p = new URL(rawUrl).pathname || '/';
    return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
  } catch {
    return rawUrl || '/';
  }
}

function computeJourneyId(routePath: string, type: string, description: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${routePath}\n${type}\n${description}`, 'utf8')
    .digest('hex')
    .slice(0, 14);
  return `jrn-${digest}`;
}

function usersForAuditRule(ruleId: string): AffectedUserGroup[] {
  const r = ruleId.toLowerCase();
  if (r === 'label' || r === 'custom-placeholder-only-label' || r === 'custom-suspicious-alt' || r === 'image-alt' || r === 'button-name') {
    return ['screen-reader'];
  }
  if (r === 'custom-focus-visible' || r.includes('focus')) {
    return ['keyboard-only', 'low-vision'];
  }
  if (r.includes('contrast')) {
    return ['low-vision'];
  }
  if (r.includes('link')) {
    return ['screen-reader', 'keyboard-only'];
  }
  return ['screen-reader'];
}

function usersForSimCategory(category: string): AffectedUserGroup[] {
  switch (category) {
    case 'keyboard-trap':
    case 'modal-escape-failed':
    case 'modal-focus-not-entered':
    case 'modal-focus-not-returned':
    case 'focus-lost':
      return ['keyboard-only', 'screen-reader'];
    case 'focus-invisible':
      return ['keyboard-only', 'low-vision'];
    case 'form-validation-unannounced':
      return ['screen-reader'];
    default:
      return ['keyboard-only'];
  }
}

function usersForDeepRule(ruleId: string): AffectedUserGroup[] {
  if (ruleId.includes('reflow') || ruleId.includes('mobile-target')) return ['mobile-zoom'];
  if (ruleId.includes('contrast')) return ['low-vision'];
  if (ruleId.includes('captions')) return ['screen-reader'];
  return ['low-vision', 'keyboard-only'];
}

export interface EvaluateBlockedJourneysInput {
  scanId?: string;
  runsDir?: string;
  fromRunId?: string;
  agentRunsDir?: string;
  manifest?: SimpleManifest;
  auditFindings?: SimpleAuditFinding[];
  simIssues?: SimpleSimIssue[];
  deepReport?: DeepA11yReport | null;
}

/**
 * Pure deterministic mapper turning low-level findings into human-impact journeys.
 * Kept strictly in a11y-extras (separate from the Cybersecurity dashboard).
 */
export async function evaluateBlockedJourneys(
  input: EvaluateBlockedJourneysInput
): Promise<BlockedJourneysReport> {
  const scanId = input.scanId ?? `journeys-${Date.now()}`;
  const runsDir = input.runsDir ?? path.resolve('runs');
  const scanDir = resolveSafeChildDir(runsDir, scanId);
  await fs.mkdir(scanDir, { recursive: true });
  const auditLog = new TamperEvidentAuditLog(path.join(scanDir, 'audit.jsonl'));

  let manifest: SimpleManifest = input.manifest ?? {};
  let auditFindings: SimpleAuditFinding[] = input.auditFindings ?? [];
  let simIssues: SimpleSimIssue[] = input.simIssues ?? [];

  if (input.fromRunId) {
    const imported = await loadFromAgentRun(input.fromRunId, input.agentRunsDir);
    if (!input.manifest && imported.files.manifest) {
      manifest = imported.files.manifest as SimpleManifest;
    }
    if (!input.auditFindings && imported.files.audit) {
      const a = imported.files.audit as { findings?: SimpleAuditFinding[] };
      auditFindings = a.findings ?? [];
    }
    if (!input.simIssues && imported.files.simulation) {
      const s = imported.files.simulation as { issues?: SimpleSimIssue[] };
      simIssues = s.issues ?? [];
    }
  }

  const deepFindings = input.deepReport?.findings ?? [];

  const paths =
    manifest.interactionPaths && manifest.interactionPaths.length > 0
      ? manifest.interactionPaths
      : (manifest.routes ?? []).map((r, i) => ({
          id: `route-visit-${i + 1}`,
          routeUrl: r.url,
          type: 'navigation',
          description: `Visit ${r.path ?? routePathOf(r.url)}`,
          steps: [`Open ${r.url}`],
        }));

  const journeys: JourneyAssessment[] = paths.map((jp) => {
    const rPath = routePathOf(jp.routeUrl);
    const affected = new Set<AffectedUserGroup>();
    const linked = new Set<string>();
    const reasons: string[] = [];
    let isBlocked = false;
    let isDegraded = false;
    let blockingStep: string | null = null;

    // 1. Audit findings on this route
    for (const f of auditFindings) {
      if (routePathOf(f.routeUrl) !== rPath) continue;
      if (f.status === 'best-practice') continue;

      const relevant =
        (jp.type === 'form-submission' && (f.ruleId === 'label' || f.ruleId === 'custom-placeholder-only-label' || f.ruleId.includes('form'))) ||
        (jp.type === 'modal-open' && (f.ruleId === 'label' || f.ruleId.includes('focus') || f.ruleId.includes('dialog'))) ||
        f.severity === 'critical' ||
        f.severity === 'serious' ||
        jp.type === 'navigation';

      if (!relevant) continue;

      linked.add(f.id);
      usersForAuditRule(f.ruleId).forEach((u) => affected.add(u));
      reasons.push(`[audit:${f.severity}] ${f.ruleId} on ${f.selector}: ${f.title}`);

      if (f.status === 'violation' && (f.severity === 'critical' || f.severity === 'serious')) {
        isBlocked = true;
        blockingStep = blockingStep ?? (jp.steps[0] || jp.description);
      } else {
        isDegraded = true;
      }
    }

    // 2. Simulation issues on this route
    for (const iss of simIssues) {
      if (routePathOf(iss.routeUrl) !== rPath) continue;
      const modalIssue = iss.category.startsWith('modal-');
      const formIssue = iss.category.startsWith('form-');
      if (modalIssue && jp.type !== 'modal-open' && jp.type !== 'navigation') continue;
      if (formIssue && jp.type !== 'form-submission' && jp.type !== 'navigation') continue;

      linked.add(iss.id);
      usersForSimCategory(iss.category).forEach((u) => affected.add(u));
      reasons.push(`[sim:${iss.severity}] ${iss.category} on ${iss.selector}: ${iss.title}`);

      if (
        iss.category === 'keyboard-trap' ||
        iss.category === 'modal-focus-not-entered' ||
        iss.category === 'modal-escape-failed' ||
        iss.category === 'form-validation-unannounced' ||
        iss.severity === 'critical' ||
        iss.severity === 'serious'
      ) {
        isBlocked = true;
        blockingStep = blockingStep ?? (jp.steps[Math.min(1, jp.steps.length - 1)] || jp.description);
      } else {
        isDegraded = true;
      }
    }

    // 3. Deep A11y findings on this route
    for (const df of deepFindings) {
      if (routePathOf(df.url) !== rPath) continue;
      linked.add(df.id);
      usersForDeepRule(df.ruleId).forEach((u) => affected.add(u));
      reasons.push(`[deep:${df.severity}] ${df.ruleId} (${df.viewportOrTheme}) on ${df.selector}`);
      if (df.status === 'violation' && df.ruleId === 'deep-reflow-overflow') {
        isBlocked = true;
        blockingStep = blockingStep ?? (jp.steps[0] || jp.description);
      } else {
        isDegraded = true;
      }
    }

    const status: JourneyStatus = isBlocked ? 'blocked' : isDegraded ? 'degraded' : 'clear';
    return {
      id: computeJourneyId(rPath, jp.type, jp.description),
      routeUrl: redactString(jp.routeUrl).value,
      routePath: rPath,
      type: jp.type,
      description: redactString(jp.description).value,
      status,
      affectedUsers: Array.from(affected).sort(),
      blockingStep: blockingStep ? redactString(blockingStep).value : null,
      linkedFindingIds: Array.from(linked).sort(),
      reasons: reasons.map((r) => redactString(r).value),
    };
  });

  const report = redactData(
    BlockedJourneysReportSchema.parse({
      schemaVersion: '1.0',
      scanId,
      generatedAt: new Date().toISOString(),
      sourceRunId: input.fromRunId ?? null,
      summary: {
        totalJourneys: journeys.length,
        blocked: journeys.filter((j) => j.status === 'blocked').length,
        degraded: journeys.filter((j) => j.status === 'degraded').length,
        clear: journeys.filter((j) => j.status === 'clear').length,
      },
      journeys,
      disclaimer: DISCLAIMER,
    })
  ).value;

  await fs.writeFile(
    path.join(scanDir, 'a11y-blocked-journeys.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );
  await auditLog.append('blocked-journeys-finished', {
    scanId,
    totalJourneys: report.summary.totalJourneys,
    blocked: report.summary.blocked,
  });

  return report;
}
