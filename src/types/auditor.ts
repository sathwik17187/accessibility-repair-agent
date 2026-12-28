import path from 'node:path';
import { z } from 'zod';

export const FindingStatusSchema = z.enum(['violation', 'needs-review', 'best-practice']);
export type FindingStatus = z.infer<typeof FindingStatusSchema>;

export const FindingSeveritySchema = z.enum(['critical', 'serious', 'moderate', 'minor']);
export type FindingSeverity = z.infer<typeof FindingSeveritySchema>;

export const FindingSourceToolSchema = z.enum(['axe-core', 'custom', 'ollama']);
export type FindingSourceTool = z.infer<typeof FindingSourceToolSchema>;

export const AuditFindingSchema = z.object({
  id: z.string(),
  status: FindingStatusSchema,
  routeUrl: z.string(),
  stateId: z.string(),
  alsoSeenIn: z.array(z.string()),
  ruleId: z.string(),
  title: z.string(),
  description: z.string(),
  wcagRef: z.array(z.string()),
  severity: FindingSeveritySchema,
  selector: z.string(),
  htmlSnippet: z.string().max(1000),
  failureSummary: z.string(),
  remediationHint: z.string(),
  helpUrl: z.string().nullable(),
  sourceTool: FindingSourceToolSchema,
  screenshotPath: z.string().nullable(),
  aiExplanation: z.string().nullable(),
});

export type AuditFinding = z.infer<typeof AuditFindingSchema>;

export const SkippedAuditTargetSchema = z.object({
  routeUrl: z.string(),
  stateId: z.string(),
  reason: z.string(),
});

export type SkippedAuditTarget = z.infer<typeof SkippedAuditTargetSchema>;

export const AuditFindingsReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  status: z.enum(['complete', 'partial', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string(),
  tools: z.object({
    axeVersion: z.string(),
    playwrightVersion: z.string(),
    ollamaModel: z.string().nullable(),
  }),
  coverage: z.object({
    routesPlanned: z.number().int().min(0),
    routesAudited: z.number().int().min(0),
    statesPlanned: z.number().int().min(0),
    statesAudited: z.number().int().min(0),
    skipped: z.array(SkippedAuditTargetSchema),
  }),
  summary: z.object({
    byStatus: z.record(z.string(), z.number().int().min(0)),
    bySeverity: z.record(z.string(), z.number().int().min(0)),
    byRule: z.record(z.string(), z.number().int().min(0)),
  }),
  aiReview: z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    reviewed: z.number().int().min(0),
    failed: z.number().int().min(0),
    message: z.string().nullable(),
  }),
  findings: z.array(AuditFindingSchema),
});

export type AuditFindingsReport = z.infer<typeof AuditFindingsReportSchema>;

export const AuditConfigSchema = z.object({
  pageTimeoutMs: z.number().int().min(1000).max(120000).default(30000),
  stateTimeoutMs: z.number().int().min(1000).max(60000).default(15000),
  captureScreenshots: z.boolean().default(true),
  runCustomChecks: z.boolean().default(true),
  enableAi: z.boolean().default(false),
  ollamaHost: z.string().url().optional(),
  ollamaModel: z.string().min(1).optional(),
  aiMaxItems: z.number().int().min(1).max(200).default(25),
});

export type AuditConfig = z.infer<typeof AuditConfigSchema>;

export const RUN_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

export function isValidRunId(runId: string): boolean {
  if (!runId || typeof runId !== 'string') return false;
  if (runId.includes('..') || runId.includes('/') || runId.includes('\\') || runId.includes('\0')) {
    return false;
  }
  return RUN_ID_PATTERN.test(runId);
}

export function resolveSafeRunDir(runsDir: string, runId: string): string {
  if (!isValidRunId(runId)) {
    throw new Error(`Invalid run ID "${runId}". Expected alphanumeric, hyphen, or underscore characters only.`);
  }
  const base = path.resolve(runsDir);
  const resolved = path.resolve(base, runId);
  const rel = path.relative(base, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Run ID "${runId}" resolves outside the runs directory.`);
  }
  return resolved;
}

export const AiRuleExplanationSchema = z.object({
  explanation: z.string().min(1).max(1200),
});

export type AiRuleExplanation = z.infer<typeof AiRuleExplanationSchema>;

export const AiTextReviewSchema = z.object({
  verdict: z.enum(['likely-problem', 'likely-fine', 'unsure']),
  reason: z.string().min(1).max(600),
});

export type AiTextReview = z.infer<typeof AiTextReviewSchema>;

export type AuditEvent =
  | { type: 'audit-started'; runId: string; routesPlanned: number; statesPlanned: number; timestamp: string }
  | { type: 'page-audited'; runId: string; routeUrl: string; findingsCount: number; timestamp: string }
  | { type: 'state-audited'; runId: string; routeUrl: string; stateId: string; findingsCount: number; timestamp: string }
  | { type: 'page-skipped'; runId: string; routeUrl: string; stateId: string; reason: string; timestamp: string }
  | { type: 'audit-finished'; runId: string; status: AuditFindingsReport['status']; report: AuditFindingsReport; timestamp: string };
