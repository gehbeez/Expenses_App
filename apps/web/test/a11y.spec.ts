import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, onboard, test } from './fixtures.ts';
import { addEntry, ROUTES, show, toArabic } from './routes.ts';

// EP-025 automated accessibility checks on every screen (docs/ep-025/accessibility.md, D5).
// Passing these is not proof of accessibility: the manual screen-reader passes are separate.

test.use({ actionTimeout: 10_000 });

const LANGUAGES = ['en', 'ar'] as const;

async function seed(page: Page, language: 'en' | 'ar') {
  await onboard(page, { opening: '1000' });
  await addEntry(page, '100', 'Salary', true);
  await addEntry(page, '25.50', 'Groceries');
  if (language === 'ar') await toArabic(page);
}

/** Waits until the screen stops adding or replacing controls (widgets load one by one). */
async function settled(page: Page) {
  const count = () => page.locator('main :is(a, button, input, select, textarea, summary)').count();
  let last = -1;
  for (let i = 0; i < 20; i++) {
    const now = await count();
    if (now === last) return;
    last = now;
    await page.waitForTimeout(150);
  }
}

for (const language of LANGUAGES) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: every screen has no violations (${language}, ${scheme})`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.emulateMedia({ colorScheme: scheme });
      await seed(page, language);
      const found: Record<string, string[]> = {};
      for (const route of ROUTES) {
        await show(page, route);
        const { violations } = await new AxeBuilder({ page }).analyze();
        if (violations.length > 0) {
          found[route.name] = violations.map((v) => `${v.id}: ${v.nodes.length}`);
        }
      }
      expect(found).toEqual({});
    });
  }

  test(`keyboard: every control on every screen is reached in order, with visible focus and no trap (${language})`, async ({
    page,
    browserName,
  }) => {
    // Safari-family browsers skip links on Tab unless the user changes a setting.
    test.skip(browserName === 'webkit', 'WebKit tabs through form controls only by default');
    test.setTimeout(240_000);
    await seed(page, language);
    for (const route of ROUTES) {
      await show(page, route);
      // EP-106: Home first shows its cached data, which still holds the "Getting started"
      // checklist from before the seeded entries (ADR-015), then the fresh figures; its wallet
      // cards and recent rows come from reads of their own, a little later. On a busy machine
      // each step can outlast a settle interval, so wait for all of Home's data first.
      if (route.name === 'S02') {
        await expect(page.locator('[data-screen-id="S02"] .home-grid')).toBeVisible();
        await expect(page.getByTestId('home-wallets')).toBeVisible();
        await expect(page.getByTestId('home-recent').getByRole('link')).not.toHaveCount(0);
      }
      await settled(page);
      // Number the controls that Tab should reach in main, in document order.
      const expected = await page.evaluate(() => {
        const selector =
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
          'select:not([disabled]), textarea:not([disabled]), summary, [tabindex]';
        let n = 0;
        for (const el of document.querySelectorAll<HTMLElement>(`main :is(${selector})`)) {
          el.removeAttribute('data-kb');
          if (el.tabIndex < 0 || el.closest('[inert], [hidden]')) continue;
          // Hidden ones, closed <details> content included, take no Tab stop.
          if (!el.checkVisibility({ visibilityProperty: true })) continue;
          // A native radio group takes one Tab stop: its checked option, or the first one.
          if (el instanceof HTMLInputElement && el.type === 'radio' && el.name !== '') {
            const group = [
              ...document.querySelectorAll<HTMLInputElement>(
                `input[type="radio"][name="${CSS.escape(el.name)}"]`,
              ),
            ];
            const stop = group.find((r) => r.checked) ?? group[0];
            if (stop !== el) continue;
          }
          el.setAttribute('data-kb', String(n++));
        }
        return n;
      });
      await page.locator('body').evaluate((body) => {
        (document.activeElement as HTMLElement | null)?.blur();
        body.focus();
      });
      const reached: number[] = [];
      const unseen: string[] = [];
      const unnumbered: string[] = [];
      const trail: string[] = [];
      let left = false;
      for (let i = 0; i < expected + 20 && !left; i++) {
        await page.keyboard.press('Tab');
        const state = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return { where: 'none' as const };
          const style = getComputedStyle(el);
          // A native date and time input moves focus through its own fields with Tab and
          // draws the focus on the field itself, which the page cannot style.
          const native =
            el instanceof HTMLInputElement && /^(date|time|datetime-local)$/.test(el.type);
          const ring = (s: CSSStyleDeclaration) =>
            (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
          // A search field draws its focus on its frame (`.search-bar:focus-within`).
          const frame = el.parentElement?.closest('.search-bar');
          const visible =
            native ||
            ring(style) ||
            (frame !== null && frame !== undefined && ring(getComputedStyle(frame)));
          const index = el.getAttribute('data-kb');
          return {
            where: el.closest('main') ? ('main' as const) : ('outside' as const),
            index: index === null ? null : Number(index),
            visible,
            name: `${el.tagName} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}`,
          };
        });
        trail.push(
          state.where === 'none' ? '(page)' : `${state.where} ${state.index} ${state.name}`,
        );
        if (state.where === 'main') {
          // Nodes replaced after numbering would make the order check meaningless.
          if (state.index === null) unnumbered.push(state.name);
          else if (reached.at(-1) !== state.index) reached.push(state.index);
          // Firefox keeps the last control as the active element when Tab moves on to the
          // browser itself: that is the end of the page, not a trap.
          else if (state.index === expected - 1) left = true;
          if (!state.visible) unseen.push(state.name);
        } else if (reached.length > 0) {
          left = true; // Tab moved on past main, to the page or the browser: no trap.
        }
      }
      const where = `${route.name} (${language})\n${trail.join('\n')}\n`;
      expect(unnumbered, `${where}: controls changed while tabbing`).toEqual([]);
      expect(unseen, `${where}: focus not visible`).toEqual([]);
      // A screen with no controls (S17 without cloud configuration) has nothing to leave.
      if (expected > 0) expect(left, `${where}: Tab never left main`).toBe(true);
      expect(reached, `${where}: every control once, in document order`).toEqual(
        Array.from({ length: expected }, (_, i) => i),
      );
    }
  });

  test(`200% text: no sideways scroll and no clipped text from 320 to 1280 px (${language})`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await seed(page, language);
    // The browser's text size setting doubles the root size; app type sizes are in rem.
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    for (const width of [320, 375, 640, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of ROUTES) {
        await show(page, route);
        const problems = await page.evaluate(() => {
          const clipped: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('main *')) {
            const style = getComputedStyle(el);
            const hides = ['hidden', 'clip'].includes(style.overflowX);
            // Visually hidden labels are 1 px boxes on purpose.
            if (el.clientWidth <= 1) continue;
            // Form fields scroll their own text by design.
            if (el.matches('input, select, textarea')) continue;
            if (hides && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis') {
              clipped.push(`${el.tagName}.${el.className}: ${el.textContent?.trim().slice(0, 30)}`);
            }
          }
          const root = document.documentElement;
          return { clipped, sideways: root.scrollWidth - root.clientWidth };
        });
        expect(problems, `${route.name} at ${width} px`).toEqual({ clipped: [], sideways: 0 });
      }
    }
  });
}
