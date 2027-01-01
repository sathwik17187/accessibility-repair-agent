import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isValidSafeId,
  loadFromAgentRun,
  loadPatchFilesFromPath,
  resolveSafeChildDir,
  resolveSafeFilePath,
  validateTargetUrl,
} from '../src/core/inputLoader.js';
import { redactData, redactString } from '../src/core/redact.js';
import { GENESIS_HASH, TamperEvidentAuditLog, verifyAuditLog } from '../src/core/auditLog.js';

let tmpDir: string;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shield-phase0-'));
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 0: inputLoader', () => {
  it('accepts safe IDs and rejects traversal or injection attempts', () => {
    expect(isValidSafeId('scan-2027-01')).toBe(true);
    expect(isValidSafeId('run_abc123')).toBe(true);

    for (const bad of ['../secret', '..\\secret', 'a/b', 'a..b', '', '.hidden', 'a\0b']) {
      expect(isValidSafeId(bad)).toBe(false);
      expect(() => resolveSafeChildDir(tmpDir, bad)).toThrow();
    }

    expect(() => resolveSafeFilePath(tmpDir, '../../etc/passwd')).toThrow();
    expect(() => resolveSafeFilePath(tmpDir, path.join(tmpDir, 'file.txt'))).toThrow();
    expect(resolveSafeFilePath(tmpDir, 'patches/fix.patch')).toBe(
      path.join(tmpDir, 'patches', 'fix.patch')
    );
  });

  it('validates HTTP/HTTPS URLs and rejects unsafe schemes', () => {
    expect(validateTargetUrl('http://127.0.0.1:4173/demo-target').hostname).toBe('127.0.0.1');
    expect(() => validateTargetUrl('javascript:alert(1)')).toThrow();
    expect(() => validateTargetUrl('file:///etc/passwd')).toThrow();
    expect(() => validateTargetUrl('not-a-url')).toThrow();
  });

  it('loads direct patch files and optional read-only agent run imports', async () => {
    const patchDir = path.join(tmpDir, 'patches');
    await fs.mkdir(patchDir, { recursive: true });
    await fs.writeFile(path.join(patchDir, 'a.patch'), '--- a/x\n+++ b/x\n', 'utf8');
    await fs.writeFile(path.join(patchDir, 'notes.txt'), 'ignore me', 'utf8');

    const loaded = await loadPatchFilesFromPath(patchDir);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].filePath).toBe('a.patch');

    // Optional read-only bridge
    const fakeRunsDir = path.join(tmpDir, 'agent-runs');
    const fakeRunDir = path.join(fakeRunsDir, 'crawl-999');
    await fs.mkdir(path.join(fakeRunDir, 'patches'), { recursive: true });
    await fs.writeFile(path.join(fakeRunDir, '05-repairs.json'), JSON.stringify({ ok: true }), 'utf8');
    await fs.writeFile(path.join(fakeRunDir, 'patches', 'p1.patch'), '--- a/a\n+++ b/a\n', 'utf8');

    const imported = await loadFromAgentRun('crawl-999', fakeRunsDir);
    expect(imported.files.repairs).toEqual({ ok: true });
    expect(imported.patches).toHaveLength(1);
    expect(imported.files.audit).toBeNull();
  });
});

describe('Phase 0: redact', () => {
  it('masks emails, JWTs, bearer tokens, API keys, cookies, query secrets, cards, and phones', () => {
    const sample = [
      'user: alice@example.com',
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456',
      'header: Bearer supersecretbearertoken12345',
      'key: sk-1234567890abcdefghij',
      'Set-Cookie: session=abcdef123456; HttpOnly',
      'url: https://example.com/cb?access_token=mysecret999&page=1',
      'password=myPassword123',
      'card: 4111-1111-1111-1111',
      'phone: +1 (555) 234-5678',
    ].join('\n');

    const { value, summary } = redactString(sample);
    expect(value).not.toContain('alice@example.com');
    expect(value).not.toContain('signature123456');
    expect(value).not.toContain('supersecretbearertoken12345');
    expect(value).not.toContain('sk-1234567890abcdefghij');
    expect(value).not.toContain('session=abcdef123456');
    expect(value).not.toContain('mysecret999');
    expect(value).not.toContain('myPassword123');
    expect(value).not.toContain('4111-1111-1111-1111');
    expect(value).not.toContain('234-5678');

    expect(value).toContain('[REDACTED:EMAIL]');
    expect(value).toContain('[REDACTED:JWT]');
    expect(value).toContain('[REDACTED:TOKEN]');
    expect(value).toContain('[REDACTED:API_KEY]');
    expect(value).toContain('[REDACTED:COOKIE]');
    expect(value).toContain('[REDACTED:SECRET]');
    expect(value).toContain('[REDACTED:CARD]');
    expect(value).toContain('[REDACTED:PHONE]');
    expect(summary.redactedCount).toBeGreaterThanOrEqual(8);
  });

  it('recursively masks nested objects without mutating the original input', () => {
    const original = {
      nested: {
        email: 'bob@domain.org',
        items: ['Bearer abcdefghijklmnop1234'],
      },
      count: 42,
    };

    const { value } = redactData(original);
    expect(value.nested.email).toBe('[REDACTED:EMAIL]');
    expect(value.nested.items[0]).toBe('Bearer [REDACTED:TOKEN]');
    expect(value.count).toBe(42);
    // Original object remains unmutated
    expect(original.nested.email).toBe('bob@domain.org');
  });
});

describe('Phase 0: auditLog', () => {
  it('builds a valid SHA-256 hash chain and verifies intact entries', async () => {
    const logPath = path.join(tmpDir, 'audit-intact.jsonl');
    const log = new TamperEvidentAuditLog(logPath);

    const e0 = await log.append('scan-started', { url: 'http://127.0.0.1:4174', email: 'a@b.com' });
    const e1 = await log.append('patch-checked', { patch: 'p1.patch', verdict: 'approve' });
    const e2 = await log.append('scan-finished', { status: 'complete' });

    expect(e0.prevHash).toBe(GENESIS_HASH);
    expect(e1.prevHash).toBe(e0.entryHash);
    expect(e2.prevHash).toBe(e1.entryHash);

    const raw = await fs.readFile(logPath, 'utf8');
    expect(raw).not.toContain('a@b.com');

    const result = await verifyAuditLog(logPath);
    expect(result).toEqual({
      valid: true,
      checked: 3,
      brokenAtIndex: null,
      reason: null,
    });
  });

  it('detects a modified line immediately', async () => {
    const logPath = path.join(tmpDir, 'audit-modified.jsonl');
    const log = new TamperEvidentAuditLog(logPath);
    await log.append('action-0', { ok: true });
    await log.append('action-1', { ok: true });
    await log.append('action-2', { ok: true });

    const lines = (await fs.readFile(logPath, 'utf8')).trim().split('\n');
    const obj = JSON.parse(lines[1]);
    obj.action = 'action-1-TAMPERED';
    lines[1] = JSON.stringify(obj);
    await fs.writeFile(logPath, `${lines.join('\n')}\n`, 'utf8');

    const result = await verifyAuditLog(logPath);
    expect(result.valid).toBe(false);
    expect(result.brokenAtIndex).toBe(1);
    expect(result.reason).toContain('entryHash mismatch');
  });

  it('detects a deleted line immediately', async () => {
    const logPath = path.join(tmpDir, 'audit-deleted.jsonl');
    const log = new TamperEvidentAuditLog(logPath);
    await log.append('step-0', { n: 0 });
    await log.append('step-1', { n: 1 });
    await log.append('step-2', { n: 2 });

    const lines = (await fs.readFile(logPath, 'utf8')).trim().split('\n');
    // Delete middle line (index 1)
    const tampered = [lines[0], lines[2]];
    await fs.writeFile(logPath, `${tampered.join('\n')}\n`, 'utf8');

    const result = await verifyAuditLog(logPath);
    expect(result.valid).toBe(false);
    expect(result.brokenAtIndex).toBe(1);
    expect(result.reason).toContain('Sequence gap');
  });
});
