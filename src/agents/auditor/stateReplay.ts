import type { Page } from 'playwright';
import type { PageState } from '../../types/crawler.js';
import { waitForPageReady } from '../../utils/browser.js';

export interface ReplayStateResult {
  replayed: boolean;
  reason?: string;
}

/**
 * Reloads the page cleanly and replays only the Crawler's recorded trigger step
 * for a non-initial PageState, verifying that the expected state appeared.
 */
export async function replayPageState(
  page: Page,
  routeUrl: string,
  state: PageState,
  targetOrigin: string,
  timeoutMs = 15000
): Promise<ReplayStateResult> {
  if (state.stateId === 'initial') {
    return { replayed: true };
  }

  if (!state.triggerSelector) {
    return {
      replayed: false,
      reason: `State "${state.stateId}" has no recorded triggerSelector to replay.`,
    };
  }

  const deadline = Date.now() + timeoutMs;
  const remaining = () => Math.max(500, deadline - Date.now());

  try {
    // Always reload first so prior state probes cannot contaminate this state
    await page.goto(routeUrl, {
      waitUntil: 'domcontentloaded',
      timeout: remaining(),
    });
    await waitForPageReady(page, remaining());

    const beforeDialogs = await page.locator('[role="dialog"], dialog[open]').count();
    const beforeVisible = await page.locator('button:visible, a:visible, input:visible').count();

    const trigger = page.locator(state.triggerSelector).first();
    const isVisible = await trigger.isVisible({ timeout: Math.min(2000, remaining()) }).catch(() => false);
    if (!isVisible) {
      return {
        replayed: false,
        reason: `Trigger "${state.triggerSelector}" is not visible after reloading ${routeUrl}.`,
      };
    }

    await trigger.click({ timeout: Math.min(4000, remaining()) });
    await page.waitForTimeout(250);

    // Ensure trigger didn't navigate off-origin
    const currentUrl = page.url();
    if (new URL(currentUrl).origin !== targetOrigin) {
      return {
        replayed: false,
        reason: `Replaying state "${state.stateId}" navigated off-origin to ${currentUrl}.`,
      };
    }

    const afterDialogs = await page.locator('[role="dialog"], dialog[open]').count();
    const afterVisible = await page.locator('button:visible, a:visible, input:visible').count();
    const ariaExpanded = await trigger.getAttribute('aria-expanded').catch(() => null);
    const ariaSelected = await trigger.getAttribute('aria-selected').catch(() => null);

    const dialogDelta = afterDialogs - beforeDialogs;
    const visibleDelta = afterVisible - beforeVisible;

    const stateAppeared =
      (state.revealedDialogs > 0 && dialogDelta > 0) ||
      (state.revealedDialogs === 0 && state.revealedElements > 0 && visibleDelta > 0) ||
      (state.revealedDialogs === 0 &&
        state.revealedElements === 0 &&
        (currentUrl === state.urlAfter || ariaExpanded === 'true' || ariaSelected === 'true'));

    if (!stateAppeared) {
      return {
        replayed: false,
        reason: `State "${state.stateId}" did not reproduce expected change (expected dialogs=${state.revealedDialogs}, got ${dialogDelta}; expected elements=${state.revealedElements}, got ${visibleDelta}).`,
      };
    }

    return { replayed: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      replayed: false,
      reason: `Failed to replay state "${state.stateId}": ${message}`,
    };
  }
}
