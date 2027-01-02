import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ScreenReaderDiffReportSchema,
  diffSnapshots,
  runScreenReaderDiff,
} from '../src/a11y-extras/screenReaderDiff.js';

let tmpDir: string;
let tmpRunsDir: string;
let beforeDir: string;
let afterDir: string;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shield-phase7-'));
  tmpRunsDir = path.join(tmpDir, 'runs');
  beforeDir = path.join(tmpDir, 'before');
  afterDir = path.join(tmpDir, 'after');
  await fs.mkdir(beforeDir, { recursive: true });
  await fs.mkdir(afterDir, { recursive: true });

  await fs.writeFile(
    path.join(beforeDir, 'index.html'),
    `<!doctype html><html lang="en"><body><main>
      <h1>Shop</h1>
      <input name="coupon" type="text" />
      <a href="/guide">click here</a>
    </main></body></html>`,
    'utf8'
  );

  await fs.writeFile(
    path.join(afterDir, 'index.html'),
    `<!doctype html><html lang="en"><body><main>
      <h1>Shop</h1>
      <label for="coupon">Coupon code</label>
      <input id="coupon" name="coupon" type="text" />
      <a href="/guide">View Guide</a>
    </main></body></html>`,
    'utf8'
  );
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 7: Before / After Screen-Reader View (a11y-extras)', () => {
  it('captures ariaSnapshot diff showing newly named controls and link improvements', async () => {
    const report = await runScreenReaderDiff({
      scanId: 'p7-improved',
      runsDir: tmpRunsDir,
      beforeDir,
      afterDir,
      routes: ['/'],
    });

    const parsed = ScreenReaderDiffReportSchema.parse(report);
    expect(parsed.summary.routesCompared).toBe(1);
    const route = parsed.routes[0];
    expect(route.addedLines.some((l) => l.includes('textbox "Coupon code"'))).toBe(true);
    expect(route.addedLines.some((l) => l.includes('link "View Guide"'))).toBe(true);
    expect(route.regressionWarnings).toHaveLength(0);
  }, 45000);

  it('flags a regression warning when an accessible name is removed', () => {
    const res = diffSnapshots(
      '/',
      '- main:\n  - textbox "Email address"\n',
      '- main:\n  - textbox\n'
    );
    expect(res.regressionWarnings.length).toBeGreaterThan(0);
    expect(res.regressionWarnings[0]).toContain('Email address');
  });
});
