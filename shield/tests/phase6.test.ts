import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BlockedJourneysReportSchema,
  evaluateBlockedJourneys,
} from '../src/a11y-extras/blockedJourneys.js';

let tmpRunsDir: string;

beforeAll(async () => {
  tmpRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shield-phase6-'));
});

afterAll(async () => {
  await fs.rm(tmpRunsDir, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 6: Blocked Journeys (a11y-extras)', () => {
  it('classifies journeys as blocked, degraded, and clear with affected user groups', async () => {
    const report = await evaluateBlockedJourneys({
      scanId: 'p6-test',
      runsDir: tmpRunsDir,
      manifest: {
        interactionPaths: [
          {
            id: 'p-modal',
            routeUrl: 'http://127.0.0.1:4173/modal',
            type: 'modal-open',
            description: 'Open promo modal and close with Escape',
            steps: ['Click Open Promo Modal', 'Press Escape'],
          },
          {
            id: 'p-form',
            routeUrl: 'http://127.0.0.1:4173/checkout',
            type: 'form-submission',
            description: 'Apply coupon code',
            steps: ['Focus coupon input', 'Type code'],
          },
          {
            id: 'p-settings',
            routeUrl: 'http://127.0.0.1:4173/settings',
            type: 'tab-switch',
            description: 'Switch to Notifications tab',
            steps: ['Click Notifications tab'],
          },
        ],
      },
      auditFindings: [
        {
          id: 'a-coupon',
          routeUrl: 'http://127.0.0.1:4173/checkout',
          ruleId: 'custom-placeholder-only-label',
          status: 'needs-review',
          severity: 'moderate',
          selector: 'input[name="coupon"]',
          title: 'Placeholder only label',
        },
      ],
      simIssues: [
        {
          id: 's-trap',
          routeUrl: 'http://127.0.0.1:4173/modal',
          category: 'keyboard-trap',
          severity: 'critical',
          selector: '#trap',
          title: 'Keyboard trap inside modal',
        },
      ],
    });

    const parsed = BlockedJourneysReportSchema.parse(report);
    expect(parsed.summary.totalJourneys).toBe(3);
    expect(parsed.summary.blocked).toBe(1);
    expect(parsed.summary.degraded).toBe(1);
    expect(parsed.summary.clear).toBe(1);

    const modal = parsed.journeys.find((j) => j.routePath === '/modal')!;
    expect(modal.status).toBe('blocked');
    expect(modal.affectedUsers).toContain('keyboard-only');
    expect(modal.linkedFindingIds).toContain('s-trap');

    const form = parsed.journeys.find((j) => j.routePath === '/checkout')!;
    expect(form.status).toBe('degraded');
    expect(form.affectedUsers).toContain('screen-reader');

    const settings = parsed.journeys.find((j) => j.routePath === '/settings')!;
    expect(settings.status).toBe('clear');
    expect(parsed.disclaimer).toContain('manual');
  });
});
