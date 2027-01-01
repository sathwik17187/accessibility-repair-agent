import { z } from 'zod';

export const PatchStrategySchema = z.enum(['ollama', 'deterministic', 'skipped']);
export type PatchStrategy = z.infer<typeof PatchStrategySchema>;

export const CodePatchSchema = z.object({
  id: z.string(),
  groupId: z.string(),
  groupTitle: z.string(),
  filePath: z.string().nullable(),
  strategy: PatchStrategySchema,
  summary: z.string(),
  unifiedDiff: z.string(),
  patchFilePath: z.string().nullable(),
  applied: z.boolean(),
  buildVerified: z.boolean().nullable(),
  reason: z.string().nullable(),
});

export type CodePatch = z.infer<typeof CodePatchSchema>;

export const RepairReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  runId: z.string(),
  status: z.enum(['complete', 'partial', 'failed']),
  startedAt: z.string(),
  finishedAt: z.string(),
  sourceDir: z.string(),
  isolatedWorkspaceDir: z.string(),
  buildCommand: z.string().nullable(),
  buildPassed: z.boolean().nullable(),
  buildOutput: z.string().nullable(),
  summary: z.object({
    totalGroups: z.number().int().min(0),
    patchedGroups: z.number().int().min(0),
    patchesGenerated: z.number().int().min(0),
    patchesApplied: z.number().int().min(0),
    skippedGroups: z.number().int().min(0),
    buildVerified: z.boolean().nullable(),
  }),
  aiReview: z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    usedForPatches: z.number().int().min(0),
    failed: z.number().int().min(0),
    message: z.string().nullable(),
  }),
  patches: z.array(CodePatchSchema),
});

export type RepairReport = z.infer<typeof RepairReportSchema>;

export const RepairConfigSchema = z.object({
  targetSrcDir: z.string().min(1).optional(),
  buildCommand: z.string().min(1).optional(),
  enableAi: z.boolean().default(false),
  ollamaHost: z.string().url().optional(),
  ollamaModel: z.string().min(1).optional(),
  maxGroups: z.number().int().min(1).max(100).default(20),
});

export type RepairConfig = z.infer<typeof RepairConfigSchema>;

export const AiPatchProposalSchema = z.object({
  summary: z.string().min(1).max(300),
  originalSnippet: z.string().min(1).max(2000),
  replacementSnippet: z.string().min(1).max(2000),
});

export type AiPatchProposal = z.infer<typeof AiPatchProposalSchema>;

export type RepairEvent =
  | { type: 'repair-started'; runId: string; totalGroups: number; timestamp: string }
  | { type: 'repair-group-processed'; runId: string; groupId: string; strategy: PatchStrategy; applied: boolean; timestamp: string }
  | { type: 'repair-build-checked'; runId: string; command: string; passed: boolean; timestamp: string }
  | { type: 'repair-finished'; runId: string; status: RepairReport['status']; report: RepairReport; timestamp: string };
