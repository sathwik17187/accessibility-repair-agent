import { chromium, type Browser, type Page } from 'playwright';
import {
  CrawlConfigSchema,
  CrawlManifestSchema,
  type CrawlConfig,
  type CrawlEvent,
  type CrawlManifest,
  type DiscoveredRoute,
  type InteractionPath,
  type PageState,
} from '../types/crawler.js';

interface QueueItem {
  url: string;
  depth: number;
  via?: string;
}

export interface CrawlerOptions {
  runId?: string;
  onEvent?: (event: CrawlEvent) => void;
}

function normalizeUrl(rawUrl: string, baseUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl, baseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    parsed.hash = '';
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export class CrawlerAgent {
  async run(rawConfig: Partial<CrawlConfig> & { targetUrl: string }, options: CrawlerOptions = {}): Promise<CrawlManifest> {
    const config = CrawlConfigSchema.parse(rawConfig);
    const runId = options.runId ?? `crawl-${Date.now()}`;
    const startedAt = new Date().toISOString();
    const startMs = Date.now();
    const emit = options.onEvent ?? (() => {});

    const targetOrigin = new URL(config.targetUrl).origin;
    const initialUrl = normalizeUrl(config.targetUrl, config.targetUrl) ?? config.targetUrl;

    const visited = new Set<string>();
    const queued = new Set<string>([initialUrl]);
    const queue: QueueItem[] = [{ url: initialUrl, depth: 0 }];

    const routes: DiscoveredRoute[] = [];
    const interactionPaths: InteractionPath[] = [];
    let errorsCount = 0;

    emit({
      type: 'crawl:start',
      runId,
      targetUrl: initialUrl,
      timestamp: startedAt,
    });

    let browser: Browser | null = null;
    try {
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({
        viewport: { width: 1280, height: 800 },
      });
      await context.addInitScript('window.__name = window.__name || function(t) { return t; };');

      while (queue.length > 0 && routes.length < config.maxPages) {
        const current = queue.shift()!;
        if (visited.has(current.url)) continue;
        visited.add(current.url);

        emit({
          type: 'crawl:visit',
          runId,
          url: current.url,
          depth: current.depth,
          visitedCount: routes.length + 1,
          timestamp: new Date().toISOString(),
        });

        const page = await context.newPage();
        try {
          const response = await page.goto(current.url, {
            waitUntil: 'domcontentloaded',
            timeout: config.timeoutMs,
          });
          await page.waitForTimeout(300);

          const statusCode = response?.status() ?? null;
          const title = (await page.title()) || '(Untitled Page)';
          const finalUrl = normalizeUrl(page.url(), current.url) ?? current.url;
          const parsedFinal = new URL(finalUrl);

          const extracted = await this.extractPageData(page, finalUrl, targetOrigin);

          let screenshotDataUrl: string | null = null;
          if (config.captureScreenshots) {
            const buf = await page.screenshot({ type: 'jpeg', quality: 55, fullPage: false });
            screenshotDataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
          }

          const pageStates: PageState[] = [
            {
              stateId: 'initial',
              label: 'Initial page load',
              triggerSelector: null,
              urlAfter: finalUrl,
              revealedDialogs: 0,
              revealedElements: 0,
            },
          ];

          const routePaths: InteractionPath[] = [];

          if (current.via) {
            routePaths.push({
              id: `path-nav-${routes.length + 1}`,
              routeUrl: finalUrl,
              type: 'navigation',
              description: `Navigate to ${parsedFinal.pathname || '/'}`,
              steps: [`Open ${current.via}`, `Follow link to ${finalUrl}`],
            });
          }

          for (let i = 0; i < extracted.forms.length; i++) {
            const form = extracted.forms[i];
            const fieldSummary = form.fields.map((f) => f.label || f.name || f.type).join(', ') || 'fields';
            routePaths.push({
              id: `path-form-${routes.length + 1}-${i + 1}`,
              routeUrl: finalUrl,
              type: 'form-submission',
              description: `Complete and submit form (${fieldSummary})`,
              steps: [
                `Navigate to ${finalUrl}`,
                ...form.fields.map((f) => `Fill ${f.label || f.name || f.selector}`),
                `Submit via ${form.submitButtons[0]?.text || form.selector}`,
              ],
            });
          }

          if (config.probeInteractiveStates) {
            const probed = await this.probeStates(page, finalUrl, extracted.interactiveElements);
            pageStates.push(...probed.states);
            routePaths.push(...probed.paths);
          }

          const route: DiscoveredRoute = {
            url: finalUrl,
            path: parsedFinal.pathname + parsedFinal.search,
            title,
            depth: current.depth,
            statusCode,
            landmarks: extracted.landmarks,
            headings: extracted.headings,
            links: extracted.links,
            forms: extracted.forms,
            interactiveElements: extracted.interactiveElements,
            pageStates,
            screenshotDataUrl,
            error: null,
          };

          routes.push(route);
          interactionPaths.push(...routePaths);

          emit({
            type: 'crawl:discovered',
            runId,
            route,
            pathsAdded: routePaths.length,
            timestamp: new Date().toISOString(),
          });

          if (current.depth < config.maxDepth) {
            const nextLinks = config.sameOriginOnly
              ? extracted.links.internal
              : [...extracted.links.internal, ...extracted.links.external];

            for (const link of nextLinks) {
              if (!visited.has(link) && !queued.has(link) && routes.length + queue.length < config.maxPages * 2) {
                queued.add(link);
                queue.push({ url: link, depth: current.depth + 1, via: finalUrl });
              }
            }
          }
        } catch (err) {
          errorsCount++;
          const message = err instanceof Error ? err.message : String(err);
          const parsedErrUrl = new URL(current.url);
          const failedRoute: DiscoveredRoute = {
            url: current.url,
            path: parsedErrUrl.pathname + parsedErrUrl.search,
            title: '(Failed to load)',
            depth: current.depth,
            statusCode: null,
            landmarks: [],
            headings: [],
            links: { internal: [], external: [] },
            forms: [],
            interactiveElements: [],
            pageStates: [],
            screenshotDataUrl: null,
            error: message,
          };
          routes.push(failedRoute);
          emit({
            type: 'crawl:error',
            runId,
            url: current.url,
            message,
            timestamp: new Date().toISOString(),
          });
        } finally {
          await Promise.race([
            page.close().catch(() => {}),
            new Promise((r) => setTimeout(r, 500)),
          ]);
        }
      }

      await Promise.race([
        context.close().catch(() => {}),
        new Promise((r) => setTimeout(r, 1000)),
      ]);
    } finally {
      if (browser) {
        await Promise.race([
          browser.close().catch(() => {}),
          new Promise((r) => setTimeout(r, 1000)),
        ]);
      }
    }

    const completedAt = new Date().toISOString();
    const manifest: CrawlManifest = CrawlManifestSchema.parse({
      runId,
      status: 'completed',
      startedAt,
      completedAt,
      durationMs: Date.now() - startMs,
      config,
      summary: {
        totalRoutes: routes.length,
        totalForms: routes.reduce((acc, r) => acc + r.forms.length, 0),
        totalInteractiveElements: routes.reduce((acc, r) => acc + r.interactiveElements.length, 0),
        totalPageStates: routes.reduce((acc, r) => acc + r.pageStates.length, 0),
        totalInteractionPaths: interactionPaths.length,
        errorsCount,
      },
      routes,
      interactionPaths,
    });

    emit({
      type: 'crawl:complete',
      runId,
      manifest,
      timestamp: completedAt,
    });

    return manifest;
  }

  private async extractPageData(page: Page, pageUrl: string, targetOrigin: string) {
    return page.evaluate(
      ({ currentUrl, origin }) => {
        const buildSelector = (el: Element): string => {
          if (el.id) return `#${CSS.escape(el.id)}`;
          const dataTestId = el.getAttribute('data-testid');
          if (dataTestId) return `[data-testid="${dataTestId}"]`;
          const parts: string[] = [];
          let curr: Element | null = el;
          let depth = 0;
          while (curr && curr.nodeType === 1 && depth < 4) {
            let seg = curr.tagName.toLowerCase();
            if (curr.id) {
              parts.unshift(`#${CSS.escape(curr.id)}`);
              break;
            }
            const parentEl: Element | null = curr.parentElement;
            if (parentEl) {
              const siblings = Array.from(parentEl.children).filter((c) => c.tagName === curr!.tagName);
              if (siblings.length > 1) {
                seg += `:nth-of-type(${siblings.indexOf(curr) + 1})`;
              }
            }
            parts.unshift(seg);
            curr = parentEl;
            depth++;
          }
          return parts.join(' > ');
        };

        const getLabelForInput = (input: Element): string | null => {
          const id = input.getAttribute('id');
          if (id) {
            const explicit = document.querySelector(`label[for="${CSS.escape(id)}"]`);
            if (explicit?.textContent?.trim()) return explicit.textContent.trim();
          }
          const parentLabel = input.closest('label');
          if (parentLabel?.textContent?.trim()) return parentLabel.textContent.trim();
          const ariaLabel = input.getAttribute('aria-label');
          if (ariaLabel?.trim()) return ariaLabel.trim();
          const labelledBy = input.getAttribute('aria-labelledby');
          if (labelledBy) {
            const ref = document.getElementById(labelledBy);
            if (ref?.textContent?.trim()) return ref.textContent.trim();
          }
          return null;
        };

        const landmarks: Array<{ role: string; tag: string; label: string | null }> = [];
        const landmarkSelectors =
          'header, nav, main, aside, footer, [role="banner"], [role="navigation"], [role="main"], [role="complementary"], [role="contentinfo"], [role="search"], [role="region"]';
        document.querySelectorAll(landmarkSelectors).forEach((el) => {
          const tag = el.tagName.toLowerCase();
          const roleMap: Record<string, string> = {
            header: 'banner',
            nav: 'navigation',
            main: 'main',
            aside: 'complementary',
            footer: 'contentinfo',
          };
          const role = el.getAttribute('role') || roleMap[tag] || tag;
          const label = el.getAttribute('aria-label') || null;
          landmarks.push({ role, tag, label });
        });

        const headings: Array<{ level: number; text: string }> = [];
        document.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
          const level = Number(h.tagName.slice(1));
          const text = (h.textContent || '').trim().slice(0, 120);
          if (text) headings.push({ level, text });
        });

        const internalSet = new Set<string>();
        const externalSet = new Set<string>();
        document.querySelectorAll('a[href]').forEach((a) => {
          const href = a.getAttribute('href');
          if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('tel:')) {
            return;
          }
          try {
            const resolved = new URL(href, currentUrl);
            if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
            resolved.hash = '';
            if (resolved.pathname.length > 1 && resolved.pathname.endsWith('/')) {
              resolved.pathname = resolved.pathname.slice(0, -1);
            }
            const clean = resolved.toString();
            if (resolved.origin === origin) {
              internalSet.add(clean);
            } else {
              externalSet.add(clean);
            }
          } catch {
            // ignore malformed hrefs
          }
        });

        const forms = Array.from(document.querySelectorAll('form')).map((form) => {
          const fields = Array.from(form.querySelectorAll('input, select, textarea'))
            .filter((el) => (el.getAttribute('type') || '').toLowerCase() !== 'hidden' && (el.getAttribute('type') || '').toLowerCase() !== 'submit')
            .map((el) => ({
              tag: el.tagName.toLowerCase(),
              type: el.getAttribute('type') || el.tagName.toLowerCase(),
              name: el.getAttribute('name'),
              id: el.getAttribute('id'),
              label: getLabelForInput(el),
              placeholder: el.getAttribute('placeholder'),
              required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
              selector: buildSelector(el),
            }));

          const submitButtons = Array.from(
            form.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"]')
          ).map((btn) => ({
            text: (btn.textContent || btn.getAttribute('value') || 'Submit').trim(),
            selector: buildSelector(btn),
          }));

          return {
            selector: buildSelector(form),
            id: form.getAttribute('id'),
            action: form.getAttribute('action'),
            method: (form.getAttribute('method') || 'GET').toUpperCase(),
            fields,
            submitButtons,
          };
        });

        const interactiveElements: Array<{
          kind: 'button' | 'link' | 'modal-trigger' | 'tab' | 'dropdown' | 'menu' | 'custom-interactive';
          tag: string;
          role: string | null;
          accessibleName: string;
          selector: string;
          ariaHasPopup: string | null;
          ariaExpanded: string | null;
          ariaControls: string | null;
        }> = [];

        const seenSelectors = new Set<string>();
        const candidates = document.querySelectorAll(
          'button, [role="button"], [role="tab"], [aria-haspopup], select, details > summary, [data-modal-target], [onclick]'
        );

        candidates.forEach((el) => {
          const selector = buildSelector(el);
          if (seenSelectors.has(selector)) return;
          seenSelectors.add(selector);

          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute('role');
          const ariaHasPopup = el.getAttribute('aria-haspopup');
          const ariaExpanded = el.getAttribute('aria-expanded');
          const ariaControls = el.getAttribute('aria-controls');
          const accessibleName = (
            el.getAttribute('aria-label') ||
            el.textContent ||
            el.getAttribute('title') ||
            el.getAttribute('value') ||
            tag
          )
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 80);

          let kind: 'button' | 'link' | 'modal-trigger' | 'tab' | 'dropdown' | 'menu' | 'custom-interactive' = 'button';
          if (role === 'tab') {
            kind = 'tab';
          } else if (tag === 'select' || ariaHasPopup === 'listbox') {
            kind = 'dropdown';
          } else if (ariaHasPopup === 'menu' || role === 'menuitem') {
            kind = 'menu';
          } else if (
            ariaHasPopup === 'dialog' ||
            el.hasAttribute('data-modal-target') ||
            /modal|dialog|open/i.test(accessibleName)
          ) {
            kind = 'modal-trigger';
          } else if (tag !== 'button' && tag !== 'a') {
            kind = 'custom-interactive';
          }

          interactiveElements.push({
            kind,
            tag,
            role,
            accessibleName,
            selector,
            ariaHasPopup,
            ariaExpanded,
            ariaControls,
          });
        });

        return {
          landmarks,
          headings,
          links: {
            internal: Array.from(internalSet),
            external: Array.from(externalSet),
          },
          forms,
          interactiveElements: interactiveElements.slice(0, 60),
        };
      },
      { currentUrl: pageUrl, origin: targetOrigin }
    );
  }

  private async probeStates(
    page: Page,
    routeUrl: string,
    elements: Array<{ kind: string; accessibleName: string; selector: string }>
  ): Promise<{ states: PageState[]; paths: InteractionPath[] }> {
    const states: PageState[] = [];
    const paths: InteractionPath[] = [];

    const safeTriggers = elements
      .filter(
        (el) =>
          (el.kind === 'modal-trigger' || el.kind === 'tab' || el.kind === 'dropdown') &&
          !/delete|remove|logout|sign out|pay|purchase/i.test(el.accessibleName)
      )
      .slice(0, 5);

    for (let i = 0; i < safeTriggers.length; i++) {
      const trigger = safeTriggers[i];
      try {
        const beforeDialogs = await page.locator('[role="dialog"], dialog[open]').count();
        const beforeVisible = await page.locator('button:visible, a:visible, input:visible').count();

        const locator = page.locator(trigger.selector).first();
        if (!(await locator.isVisible({ timeout: 500 }))) continue;

        await locator.click({ timeout: 1500 });
        await page.waitForTimeout(200);

        const afterDialogs = await page.locator('[role="dialog"], dialog[open]').count();
        const afterVisible = await page.locator('button:visible, a:visible, input:visible').count();
        const revealedDialogs = Math.max(0, afterDialogs - beforeDialogs);
        const revealedElements = Math.max(0, afterVisible - beforeVisible);

        states.push({
          stateId: `state-${i + 1}`,
          label: `After activating "${trigger.accessibleName}" (${trigger.kind})`,
          triggerSelector: trigger.selector,
          urlAfter: page.url(),
          revealedDialogs,
          revealedElements,
        });

        const pathType =
          trigger.kind === 'modal-trigger'
            ? 'modal-open'
            : trigger.kind === 'tab'
              ? 'tab-switch'
              : 'dropdown-toggle';

        paths.push({
          id: `path-state-${Date.now()}-${i + 1}`,
          routeUrl,
          type: pathType,
          description: `Activate "${trigger.accessibleName}" (${trigger.kind})`,
          steps: [`Navigate to ${routeUrl}`, `Click ${trigger.selector}`, 'Verify resulting UI state & focus'],
        });

        if (revealedDialogs > 0) {
          await page.keyboard.press('Escape').catch(() => {});
          await page.waitForTimeout(150);
        }
      } catch {
        // Ignore non-clickable or transient triggers during safe probing
      }
    }

    return { states, paths };
  }
}
