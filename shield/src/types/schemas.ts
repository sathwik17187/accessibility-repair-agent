import { z } from 'zod';

export const AuditLogEntrySchema = z.object({
  index: z.number().int().min(0),
  timestamp: z.string(),
  action: z.string().min(1),
  payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
  prevHash: z.string().min(1),
  entryHash: z.string().regex(/^[a-f0-9]{64}$/),
});

export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

export const AuditLogVerificationSchema = z.object({
  valid: z.boolean(),
  checked: z.number().int().min(0),
  brokenAtIndex: z.number().int().min(0).nullable(),
  reason: z.string().nullable(),
});

export type AuditLogVerification = z.infer<typeof AuditLogVerificationSchema>;

export const LoadedPatchFileSchema = z.object({
  filePath: z.string(),
  content: z.string(),
});

export type LoadedPatchFile = z.infer<typeof LoadedPatchFileSchema>;

export const PatchDecisionSchema = z.enum(['approve', 'review', 'block']);
export type PatchDecision = z.infer<typeof PatchDecisionSchema>;

export const PatchFindingSchema = z.object({
  ruleId: z.string(),
  decision: z.enum(['review', 'block']),
  targetFile: z.string(),
  lineNumber: z.number().int().min(0),
  matchedLine: z.string(),
  reason: z.string(),
});

export type PatchFinding = z.infer<typeof PatchFindingSchema>;

export const PatchEvaluationSchema = z.object({
  patchFile: z.string(),
  targetFiles: z.array(z.string()),
  changedLines: z.number().int().min(0),
  addedLines: z.number().int().min(0),
  removedLines: z.number().int().min(0),
  decision: PatchDecisionSchema,
  findings: z.array(PatchFindingSchema),
});

export type PatchEvaluation = z.infer<typeof PatchEvaluationSchema>;

export const PatchGateReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  source: z.enum(['direct', 'from-run']),
  summary: z.object({
    totalPatches: z.number().int().min(0),
    approved: z.number().int().min(0),
    review: z.number().int().min(0),
    blocked: z.number().int().min(0),
  }),
  overallDecision: PatchDecisionSchema,
  patches: z.array(PatchEvaluationSchema),
});

export type PatchGateReport = z.infer<typeof PatchGateReportSchema>;
