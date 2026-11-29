import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export async function fresh(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.locator('h1')).toBeVisible();
}

/** Wait for the opening moment to finish: the guitar has landed and the page has settled (not the endless pearls). */
export async function settled(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.intro !== '');
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  );
}

/** axe: zero serious or critical issues, measured on the settled page (half-faded text would fail contrast). */
export async function noSeriousA11y(page: Page, label: string) {
  await settled(page);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(
    bad.map(
      (v) =>
        `${label}: ${v.id} (${v.impact}) ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    ),
  ).toEqual([]);
}

/** A CAGED step shows as done in the CAGED menu on the neck (wide screens). */
export async function stepDone(page: Page, n: number) {
  await page.locator('nav.neck').getByRole('button', { name: 'CAGED' }).click();
  const name = ['Open chords', 'Movable shapes', 'C up the neck', 'Any key', 'Make it musical'][n - 1];
  await expect(
    page.getByRole('dialog', { name: 'CAGED' }).getByRole('link', { name: new RegExp(`${name}.* Done`) }),
  ).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
}
