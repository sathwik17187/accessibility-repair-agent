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

export const SecuritySeveritySchema = z.enum(['critical', 'high', 'medium', 'low', 'info']);
export type SecuritySeverity = z.infer<typeof SecuritySeveritySchema>;

export const SecurityCategorySchema = z.enum([
  'headers',
  'cookies',
  'mixed-content',
  'sri',
  'unsafe-link',
  'inline-sink',
  'exposed-secret',
  'fetch-error',
]);
export type SecurityCategory = z.infer<typeof SecurityCategorySchema>;

export const SecurityFindingSchema = z.object({
  id: z.string(),
  url: z.string(),
  ruleId: z.string(),
  category: SecurityCategorySchema,
  severity: SecuritySeveritySchema,
  title: z.string(),
  evidence: z.string().max(500),
  remediation: z.string(),
});

export type SecurityFinding = z.infer<typeof SecurityFindingSchema>;

export const SecurityAuditReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  urlsPlanned: z.number().int().min(0),
  urlsScanned: z.number().int().min(0),
  skipped: z.array(
    z.object({
      url: z.string(),
      reason: z.string(),
    })
  ),
  summary: z.object({
    totalFindings: z.number().int().min(0),
    bySeverity: z.record(z.string(), z.number().int().min(0)),
    byCategory: z.record(z.string(), z.number().int().min(0)),
  }),
  findings: z.array(SecurityFindingSchema),
  disclaimer: z.string(),
});

export type SecurityAuditReport = z.infer<typeof SecurityAuditReportSchema>;

export const InjectionRiskLevelSchema = z.enum(['clean', 'suspicious', 'high-risk']);
export type InjectionRiskLevel = z.infer<typeof InjectionRiskLevelSchema>;

export const InjectionCategorySchema = z.enum([
  'instruction-override',
  'hidden-carrier',
  'comment-carrier',
  'zero-width-unicode',
  'encoded-payload',
  'exfiltration',
]);
export type InjectionCategory = z.infer<typeof InjectionCategorySchema>;

export const InjectionFindingSchema = z.object({
  id: z.string(),
  sourceLabel: z.string(),
  ruleId: z.string(),
  category: InjectionCategorySchema,
  risk: z.enum(['suspicious', 'high-risk']),
  evidence: z.string().max(400),
  reason: z.string(),
});
export type InjectionFinding = z.infer<typeof InjectionFindingSchema>;

export const InjectionReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  sourcesScanned: z.number().int().min(0),
  overallRisk: InjectionRiskLevelSchema,
  summary: z.object({
    totalFindings: z.number().int().min(0),
    highRisk: z.number().int().min(0),
    suspicious: z.number().int().min(0),
    byCategory: z.record(z.string(), z.number().int().min(0)),
  }),
  findings: z.array(InjectionFindingSchema),
  skipped: z.array(z.object({ source: z.string(), reason: z.string() })),
  disclaimer: z.string(),
});
export type InjectionReport = z.infer<typeof InjectionReportSchema>;

export const FinalSecurityReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  overallStatus: z.enum(['pass', 'warn', 'block']),
  auditLogIntegrity: AuditLogVerificationSchema,
  patchGate: PatchGateReportSchema.nullable(),
  securityAudit: SecurityAuditReportSchema.nullable(),
  injectionReport: InjectionReportSchema.nullable(),
  exports: z.object({
    json: z.string(),
    markdown: z.string(),
    html: z.string(),
    sarif: z.string(),
  }),
  disclaimer: z.string(),
});
export type FinalSecurityReport = z.infer<typeof FinalSecurityReportSchema>;
