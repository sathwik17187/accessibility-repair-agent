import { z } from 'zod';
import { FindingSeveritySchema } from './auditor.js';

export const SimulationIssueCategorySchema = z.enum([
  'keyboard-trap',
  'focus-invisible',
  'focus-lost',
  'modal-escape-failed',
  'modal-focus-not-entered',
  'modal-focus-not-returned',
  'form-validation-unannounced',
  'form-submission-error',
  'interactive-unresponsive',
]);

export type SimulationIssueCategory = z.infer<typeof SimulationIssueCategorySchema>;

export const SimulationIssueSchema = z.object({
  id: z.string(),
  routeUrl: z.string(),
  scenarioId: z.string(),
  category: SimulationIssueCategorySchema,
  severity: FindingSeveritySchema,
  title: z.string(),
  description: z.string(),
  selector: z.string(),
  stepIndex: z.number().int().min(0),
  evidence: z.string(),
  screenshotPath: z.string().nullable(),
  aiObservation: z.string().nullable(),
});

export type SimulationIssue = z.infer<typeof SimulationIssueSchema>;

export const SimulationScenarioTypeSchema = z.enum([
  'keyboard-navigation',
  'form-validation',
  'modal-operation',
]);

export type SimulationScenarioType = z.infer<typeof SimulationScenarioTypeSchema>;

export const SimulationScenarioResultSchema = z.object({
  scenarioId: z.string(),
  routeUrl: z.string(),
  type: SimulationScenarioTypeSchema,
  name: z.string(),
  status: z.enum(['passed', 'failed', 'skipped']),
  stepsExecuted: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  logs: z.array(z.string()),
  issuesCount: z.number().int().min(0),
});

export type SimulationScenarioResult = z.infer<typeof SimulationScenarioResultSchema>;

export const SkippedSimulationTargetSchema = z.object({
  routeUrl: z.string(),
  reason: z.string(),
});

export type SkippedSimulationTarget = z.infer<typeof SkippedSimulationTargetSchema>;

export const SimulationReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  status: z.enum(['complete', 'partial', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string(),
  coverage: z.object({
    routesPlanned: z.number().int().min(0),
    routesSimulated: z.number().int().min(0),
    scenariosExecuted: z.number().int().min(0),
    scenariosFailed: z.number().int().min(0),
    skipped: z.array(SkippedSimulationTargetSchema),
  }),
  summary: z.object({
    totalIssues: z.number().int().min(0),
    byCategory: z.record(z.string(), z.number().int().min(0)),
    bySeverity: z.record(z.string(), z.number().int().min(0)),
  }),
  aiReview: z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    summarized: z.number().int().min(0),
    message: z.string().nullable(),
  }),
  scenarios: z.array(SimulationScenarioResultSchema),
  issues: z.array(SimulationIssueSchema),
});

export type SimulationReport = z.infer<typeof SimulationReportSchema>;

export const SimulationConfigSchema = z.object({
  pageTimeoutMs: z.number().int().min(1000).max(120000).default(30000),
  actionTimeoutMs: z.number().int().min(500).max(30000).default(4000),
  maxTabSteps: z.number().int().min(3).max(100).default(30),
  captureScreenshots: z.boolean().default(true),
  enableAi: z.boolean().default(false),
  ollamaHost: z.string().url().optional(),
  ollamaModel: z.string().min(1).optional(),
});

export type SimulationConfig = z.infer<typeof SimulationConfigSchema>;

export const AiSimObservationSchema = z.object({
  observation: z.string().min(1).max(600),
});

export type SimulationEvent =
  | { type: 'sim-started'; runId: string; routesPlanned: number; timestamp: string }
  | { type: 'route-sim-started'; runId: string; routeUrl: string; timestamp: string }
  | { type: 'scenario-finished'; runId: string; scenario: SimulationScenarioResult; timestamp: string }
  | { type: 'route-skipped'; runId: string; routeUrl: string; reason: string; timestamp: string }
  | { type: 'sim-finished'; runId: string; status: SimulationReport['status']; report: SimulationReport; timestamp: string };
