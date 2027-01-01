import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AuditLogEntrySchema,
  type AuditLogEntry,
  type AuditLogVerification,
} from '../types/schemas.js';
import { redactData } from './redact.js';

export const GENESIS_HASH = 'GENESIS';

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function canonicalPayloadHash(payload: unknown): string {
  const redacted = redactData(payload).value;
  return sha256(JSON.stringify(redacted ?? null));
}

function computeEntryHash(fields: {
  index: number;
  timestamp: string;
  action: string;
  payloadHash: string;
  prevHash: string;
}): string {
  return sha256(
    `${fields.index}|${fields.timestamp}|${fields.action}|${fields.payloadHash}|${fields.prevHash}`
  );
}

/**
 * Append-only SHA-256 hash-chained JSONL audit log.
 * Modifying, inserting, reordering, or deleting any line breaks verification.
 */
export class TamperEvidentAuditLog {
  readonly logPath: string;

  constructor(logPath: string) {
    this.logPath = path.resolve(logPath);
  }

  async append(action: string, payload: unknown = null): Promise<AuditLogEntry> {
    await fs.mkdir(path.dirname(this.logPath), { recursive: true });
    const existing = await this.readEntries();
    const index = existing.length;
    const prevHash = existing.length > 0 ? existing[existing.length - 1].entryHash : GENESIS_HASH;
    const timestamp = new Date().toISOString();
    const payloadHash = canonicalPayloadHash(payload);
    const entryHash = computeEntryHash({ index, timestamp, action, payloadHash, prevHash });

    const entry = AuditLogEntrySchema.parse({
      index,
      timestamp,
      action,
      payloadHash,
      prevHash,
      entryHash,
    });

    await fs.appendFile(this.logPath, `${JSON.stringify(entry)}\n`, 'utf8');
    return entry;
  }

  async readEntries(): Promise<AuditLogEntry[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.logPath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }

    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    return lines.map((line) => AuditLogEntrySchema.parse(JSON.parse(line)));
  }

  async verify(): Promise<AuditLogVerification> {
    return verifyAuditLog(this.logPath);
  }
}

/**
 * Verifies every link and hash in a Shield JSONL audit log file.
 * Detects modified lines, deleted lines, inserted lines, and invalid JSON.
 */
export async function verifyAuditLog(logPath: string): Promise<AuditLogVerification> {
  let raw: string;
  try {
    raw = await fs.readFile(path.resolve(logPath), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { valid: true, checked: 0, brokenAtIndex: null, reason: null };
    }
    return {
      valid: false,
      checked: 0,
      brokenAtIndex: 0,
      reason: `Failed to read audit log: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < lines.length; i++) {
    let parsed: AuditLogEntry;
    try {
      parsed = AuditLogEntrySchema.parse(JSON.parse(lines[i]));
    } catch (err) {
      return {
        valid: false,
        checked: i,
        brokenAtIndex: i,
        reason: `Malformed audit log entry at line ${i}: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    if (parsed.index !== i) {
      return {
        valid: false,
        checked: i,
        brokenAtIndex: i,
        reason: `Sequence gap or reorder detected at line ${i}: expected index ${i}, got ${parsed.index}.`,
      };
    }

    if (parsed.prevHash !== expectedPrev) {
      return {
        valid: false,
        checked: i,
        brokenAtIndex: i,
        reason: `Broken hash chain at index ${i}: prevHash does not match previous entryHash.`,
      };
    }

    const expectedEntryHash = computeEntryHash({
      index: parsed.index,
      timestamp: parsed.timestamp,
      action: parsed.action,
      payloadHash: parsed.payloadHash,
      prevHash: parsed.prevHash,
    });

    if (parsed.entryHash !== expectedEntryHash) {
      return {
        valid: false,
        checked: i,
        brokenAtIndex: i,
        reason: `Tampered entry detected at index ${i}: entryHash mismatch.`,
      };
    }

    expectedPrev = parsed.entryHash;
  }

  return {
    valid: true,
    checked: lines.length,
    brokenAtIndex: null,
    reason: null,
  };
}
