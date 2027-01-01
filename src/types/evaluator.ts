import { z } from 'zod';
import { FindingSeveritySchema } from './auditor.js';

export const IssueDiffOutcomeSchema = z.enum(['resolved', 'persistent', 'regressed']);
export type IssueDiffOutcome = z.infer<typeof IssueDiffOutcomeSchema>;

export const IssueDiffEntrySchema = z.object({
  id: z.string(),
  source: z.enum(['audit', 'simulation']),
  outcome: IssueDiffOutcomeSchema,
  routePath: z.string(),
  ruleOrCategory: z.string(),
  severity: FindingSeveritySchema,
  selector: z.string(),
  status: z.string().nullable(),
  title: z.string(),
});

export type IssueDiffEntry = z.infer<typeof IssueDiffEntrySchema>;

export const EvaluationCountsSchema = z.object({
  auditFindingsCount: z.number().int().min(0),
  auditViolationsCount: z.number().int().min(0),
  auditNeedsReviewCount: z.number().int().min(0),
  auditBestPracticeCount: z.number().int().min(0),
  simulationIssuesCount: z.number().int().min(0),
});

export type EvaluationCounts = z.infer<typeof EvaluationCountsSchema>;

export const EvaluationReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  status: z.enum(['improved', 'unchanged', 'regressed', 'partial', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string(),
  servedUrl: z.string().nullable(),
  baseline: EvaluationCountsSchema,
  after: EvaluationCountsSchema,
  metrics: z.object({
    auditResolvedCount: z.number().int().min(0),
    auditPersistentCount: z.number().int().min(0),
    auditRegressedCount: z.number().int().min(0),
    simResolvedCount: z.number().int().min(0),
    simPersistentCount: z.number().int().min(0),
    simRegressedCount: z.number().int().min(0),
    netChange: z.number().int(),
    resolutionRate: z.number().min(0).max(1),
  }),
  diff: z.object({
    resolvedAuditIds: z.array(z.string()),
    persistentAuditIds: z.array(z.string()),
    regressedAuditIds: z.array(z.string()),
    resolvedSimIds: z.array(z.string()),
    persistentSimIds: z.array(z.string()),
    regressedSimIds: z.array(z.string()),
    entries: z.array(IssueDiffEntrySchema),
  }),
  disclaimer: z.string(),
});

export type EvaluationReport = z.infer<typeof EvaluationReportSchema>;

export const EvaluationConfigSchema = z.object({
  targetUrl: z.string().url().optional(),
  staticDir: z.string().min(1).optional(),
  runSimulation: z.boolean().default(true),
  pageTimeoutMs: z.number().int().min(1000).max(120000).default(30000),
  captureScreenshots: z.boolean().default(false),
});

export type EvaluationConfig = z.infer<typeof EvaluationConfigSchema>;

export type EvaluationEvent =
  | { type: 'eval-started'; runId: string; timestamp: string }
  | { type: 'eval-serving'; runId: string; servedUrl: string; timestamp: string }
  | { type: 'eval-auditing'; runId: string; timestamp: string }
  | { type: 'eval-simulating'; runId: string; timestamp: string }
  | { type: 'eval-finished'; runId: string; status: EvaluationReport['status']; report: EvaluationReport; timestamp: string };
