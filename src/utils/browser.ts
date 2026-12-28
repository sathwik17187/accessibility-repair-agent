import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

export const DEFAULT_VIEWPORT = { width: 1280, height: 800 } as const;

export const NAME_SHIM_SCRIPT = 'window.__name = window.__name || function(t) { return t; };';

export interface ContextOptions {
  viewport?: { width: number; height: number };
  reducedMotion?: 'reduce' | 'no-preference';
  extraHTTPHeaders?: Record<string, string>;
  storageState?: Parameters<Browser['newContext']>[0] extends infer T
    ? T extends { storageState?: infer S }
      ? S
      : never
    : never;
}

export async function launchBrowser(headless = true): Promise<Browser> {
  return chromium.launch({ headless });
}

export async function createConfiguredContext(
  browser: Browser,
  options: ContextOptions = {}
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: options.viewport ?? { ...DEFAULT_VIEWPORT },
    reducedMotion: options.reducedMotion ?? 'reduce',
    ...(options.extraHTTPHeaders ? { extraHTTPHeaders: options.extraHTTPHeaders } : {}),
    ...(options.storageState ? { storageState: options.storageState } : {}),
  });
  await context.addInitScript(NAME_SHIM_SCRIPT);
  return context;
}

/**
 * Waits for a page to become ready without relying solely on networkidle,
 * since sites with polling, analytics, or websockets never go idle.
 */
export async function waitForPageReady(page: Page, timeoutMs = 15000): Promise<void> {
  await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
  const loadBudget = Math.min(3000, Math.max(500, Math.floor(timeoutMs * 0.2)));
  await page.waitForLoadState('load', { timeout: loadBudget }).catch(() => {});
  await page
    .evaluate(async () => {
      if (document.fonts && typeof document.fonts.ready?.then === 'function') {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ]);
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })
    .catch(() => {});
  await page.waitForTimeout(150);
}

export async function safeClosePage(page: Page | null | undefined, timeoutMs = 500): Promise<void> {
  if (!page) return;
  await Promise.race([
    page.close().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export async function safeCloseContext(
  context: BrowserContext | null | undefined,
  timeoutMs = 1000
): Promise<void> {
  if (!context) return;
  await Promise.race([
    context.close().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

export async function safeCloseBrowser(
  browser: Browser | null | undefined,
  timeoutMs = 1500
): Promise<void> {
  if (!browser) return;
  await Promise.race([
    browser.close().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
