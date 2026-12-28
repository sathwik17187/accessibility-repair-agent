import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';
import { createServer } from '../src/server.js';
import { CrawlerAgent } from '../src/agents/crawler.js';
import { CrawlManifestSchema } from '../src/types/crawler.js';

let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('CrawlerAgent', () => {
  it('discovers routes, forms, interactive elements, and page states on the demo target', async () => {
    const agent = new CrawlerAgent();
    const events: string[] = [];

    const manifest = await agent.run(
      {
        targetUrl: `${baseUrl}/demo-target`,
        maxDepth: 2,
        maxPages: 10,
        sameOriginOnly: true,
        probeInteractiveStates: true,
        captureScreenshots: false,
      },
      {
        onEvent: (ev) => events.push(ev.type),
      }
    );

    const validated = CrawlManifestSchema.parse(manifest);
    expect(validated.status).toBe('completed');
    expect(validated.summary.totalRoutes).toBe(3);
    expect(validated.routes.map((r) => r.path)).toEqual(
      expect.arrayContaining(['/demo-target', '/demo-target/checkout', '/demo-target/settings'])
    );

    const checkout = validated.routes.find((r) => r.path === '/demo-target/checkout');
    expect(checkout).toBeDefined();
    expect(checkout!.forms).toHaveLength(1);
    const couponField = checkout!.forms[0].fields.find((f) => f.name === 'coupon');
    expect(couponField?.label).toBeNull();

    const home = validated.routes.find((r) => r.path === '/demo-target');
    expect(home).toBeDefined();
    expect(home!.pageStates.some((s) => s.revealedDialogs > 0)).toBe(true);

    expect(events[0]).toBe('crawl:start');
    expect(events[events.length - 1]).toBe('crawl:complete');
  }, 30000);

  it('serves the frontend HTML and accepts crawl requests via HTTP API', async () => {
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('Crawler Agent');

    const startRes = await fetch(`${baseUrl}/api/crawl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetUrl: `${baseUrl}/demo-target/settings`,
        maxDepth: 0,
        maxPages: 1,
        captureScreenshots: false,
      }),
    });
    expect(startRes.status).toBe(202);
    const { runId } = (await startRes.json()) as { runId: string };
    expect(runId).toMatch(/^crawl-/);

    // Poll briefly until completed
    let status = 'running';
    let data: { status: string; manifest: unknown } | null = null;
    for (let i = 0; i < 30; i++) {
      const pollRes = await fetch(`${baseUrl}/api/crawl/${runId}`);
      data = (await pollRes.json()) as { status: string; manifest: unknown };
      status = data.status;
      if (status !== 'running') break;
      await new Promise((r) => setTimeout(r, 300));
    }

    expect(status).toBe('completed');
    expect(data?.manifest).toBeTruthy();
  }, 30000);
});
