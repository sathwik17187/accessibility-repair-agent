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
