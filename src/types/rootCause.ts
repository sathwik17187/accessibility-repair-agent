import { z } from 'zod';
import { FindingSeveritySchema } from './auditor.js';

export const RootCauseCategorySchema = z.enum([
  'labels-and-forms',
  'focus-management',
  'keyboard-navigation',
  'modal-dialog',
  'contrast-and-visual',
  'links-and-navigation',
  'images-and-alt',
  'semantics-and-structure',
  'aria-and-roles',
  'other',
]);

export type RootCauseCategory = z.infer<typeof RootCauseCategorySchema>;

export const RootCauseConfidenceSchema = z.enum(['high', 'medium', 'low']);
export type RootCauseConfidence = z.infer<typeof RootCauseConfidenceSchema>;

export const SuspectedFileSchema = z.object({
  filePath: z.string(),
  lineStart: z.number().int().min(1),
  lineEnd: z.number().int().min(1),
  matchedToken: z.string(),
  matchKind: z.enum(['id', 'testid', 'name', 'aria-label', 'placeholder', 'class']),
  snippet: z.string().max(300),
  score: z.number().int().min(0),
});

export type SuspectedFile = z.infer<typeof SuspectedFileSchema>;

export const RootCauseGroupSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: RootCauseCategorySchema,
  severity: FindingSeveritySchema,
  confidence: RootCauseConfidenceSchema,
  normalizedPattern: z.string(),
  wcagRefs: z.array(z.string()),
  affectedRoutes: z.array(z.string()),
  linkedAuditFindingIds: z.array(z.string()),
  linkedSimulationIssueIds: z.array(z.string()),
  suspectedFiles: z.array(SuspectedFileSchema),
  remediationStrategy: z.string(),
  aiSummary: z.string().nullable(),
});

export type RootCauseGroup = z.infer<typeof RootCauseGroupSchema>;

export const RootCauseReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  status: z.enum(['complete', 'partial', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string(),
  inputs: z.object({
    auditReportPresent: z.boolean(),
    simulationReportPresent: z.boolean(),
    sourceDir: z.string().nullable(),
    filesIndexed: z.number().int().min(0),
  }),
  summary: z.object({
    totalGroups: z.number().int().min(0),
    totalAuditFindingsLinked: z.number().int().min(0),
    totalSimulationIssuesLinked: z.number().int().min(0),
    groupsWithSourceMatch: z.number().int().min(0),
    bySeverity: z.record(z.string(), z.number().int().min(0)),
    byCategory: z.record(z.string(), z.number().int().min(0)),
  }),
  aiReview: z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    refined: z.number().int().min(0),
    failed: z.number().int().min(0),
    message: z.string().nullable(),
  }),
  groups: z.array(RootCauseGroupSchema),
});

export type RootCauseReport = z.infer<typeof RootCauseReportSchema>;

export const RootCauseConfigSchema = z.object({
  targetSrcDir: z.string().min(1).optional(),
  enableAi: z.boolean().default(false),
  ollamaHost: z.string().url().optional(),
  ollamaModel: z.string().min(1).optional(),
  aiMaxGroups: z.number().int().min(1).max(100).default(20),
});

export type RootCauseConfig = z.infer<typeof RootCauseConfigSchema>;

export const AiRootCauseSummarySchema = z.object({
  summary: z.string().min(1).max(800),
});

export type RootCauseEvent =
  | { type: 'rc-started'; runId: string; timestamp: string }
  | { type: 'rc-indexed'; runId: string; filesIndexed: number; sourceDir: string | null; timestamp: string }
  | { type: 'rc-clustered'; runId: string; groupsCount: number; timestamp: string }
  | { type: 'rc-finished'; runId: string; status: RootCauseReport['status']; report: RootCauseReport; timestamp: string };
