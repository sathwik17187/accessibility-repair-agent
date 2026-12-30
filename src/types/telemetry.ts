import { z } from 'zod';

export const PipelineStageSchema = z.enum([
  'crawl',
  'audit',
  'simulate',
  'root-cause',
  'repair',
  'evaluate',
  'observatory',
]);

export type PipelineStage = z.infer<typeof PipelineStageSchema>;

export const TelemetryEventTypeSchema = z.enum([
  'stage-start',
  'stage-retry',
  'stage-end',
  'stage-error',
  'tool-call',
  'llm-call',
  'schema-error',
  'note',
]);

export type TelemetryEventType = z.infer<typeof TelemetryEventTypeSchema>;

export const TelemetryStatusSchema = z.enum(['ok', 'error', 'timeout', 'skipped']);
export type TelemetryStatus = z.infer<typeof TelemetryStatusSchema>;

export const TelemetryEventSchema = z.object({
  timestamp: z.string(),
  runId: z.string(),
  stage: PipelineStageSchema,
  eventType: TelemetryEventTypeSchema,
  attempt: z.number().int().min(1).default(1),
  durationMs: z.number().int().min(0).optional(),
  status: TelemetryStatusSchema.optional(),
  message: z.string(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;

export const StageSpanSchema = z.object({
  stage: PipelineStageSchema,
  attempt: z.number().int().min(1),
  startedAt: z.string(),
  finishedAt: z.string(),
  durationMs: z.number().int().min(0),
  status: TelemetryStatusSchema,
  errorMessage: z.string().nullable(),
  artifactPath: z.string().nullable(),
});

export type StageSpan = z.infer<typeof StageSpanSchema>;

export const TracesFileSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  status: z.enum(['running', 'complete', 'partial', 'failed']),
  spans: z.array(StageSpanSchema),
});

export type TracesFile = z.infer<typeof TracesFileSchema>;

export const FailureClassificationSchema = z.enum([
  'healthy',
  'target-unreachable',
  'timeout',
  'schema-validation',
  'ollama-unavailable',
  'ollama-invalid-json',
  'missing-prerequisite',
  'browser-error',
  'partial-coverage',
  'unknown',
]);

export type FailureClassification = z.infer<typeof FailureClassificationSchema>;

export const StageMetricSchema = z.object({
  stage: PipelineStageSchema,
  attempts: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  status: z.enum(['ok', 'error', 'timeout', 'skipped', 'not-run']),
  errors: z.array(z.string()),
});

export type StageMetric = z.infer<typeof StageMetricSchema>;

export const ObservatoryReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  generatedAt: z.string(),
  overallHealth: z.enum(['healthy', 'degraded', 'failed']),
  failingStage: PipelineStageSchema.nullable(),
  classification: FailureClassificationSchema,
  rootCause: z.string(),
  evidence: z.array(z.string()),
  recoverySteps: z.array(z.string()),
  stageMetrics: z.array(StageMetricSchema),
  aiDiagnosis: z.string().nullable(),
  aiReview: z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    message: z.string().nullable(),
  }),
});

export type ObservatoryReport = z.infer<typeof ObservatoryReportSchema>;

export const ObservatoryConfigSchema = z.object({
  enableAi: z.boolean().default(false),
  ollamaHost: z.string().url().optional(),
  ollamaModel: z.string().min(1).optional(),
});

export type ObservatoryConfig = z.infer<typeof ObservatoryConfigSchema>;

export const AiObservatoryDiagnosisSchema = z.object({
  diagnosis: z.string().min(1).max(1000),
});
