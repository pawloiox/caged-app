import { expect, test } from '@playwright/test';
import { noSeriousA11y } from './helpers';

test('home opens the rock course at Step 1, and old CAGED addresses still work', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/rock\/1$/);
  await expect(page.locator('h1')).toHaveText('Power chords and palm muting');
  for (const part of ['Hear it', 'Hands', 'Play it', 'Why it works', 'Make it yours', 'Write one'])
    await expect(page.getByRole('heading', { level: 2, name: new RegExp(part) })).toBeVisible();
  await page.goto('/learn/2#bench');
  await expect(page).toHaveURL(/\/caged\/2#bench$/);
  await page.goto('/rock/9');
  await expect(page).toHaveURL(/\/rock\/1$/);
});

test('Step 1: a riff climbs its tempo ladder, and an easy one can skip the slow rungs', async ({ page }) => {
  await page.goto('/rock/1');
  const riff = page.getByRole('region', { name: /Iron Man/ });
  await expect(riff.getByRole('figure', { name: 'Iron Man as tab' })).toBeVisible();
  const ladder = riff.getByRole('radiogroup', { name: 'Tempo ladder' });
  // It starts on the first rung, 60% of the record's 76 BPM, but every rung is open.
  await expect(ladder.getByRole('radio', { name: /^46/ })).toBeChecked();
  await expect(ladder.getByRole('radio', { name: /^76/ })).toBeEnabled();
  await riff.getByRole('button', { name: 'Loop it at 46 BPM' }).click();
  await expect(riff.getByRole('button', { name: 'Stop' })).toBeVisible();
  // After the count-in (four beats at 46 BPM), the playhead walks the tab.
  await expect(page.locator('.tab-col.playing').first()).toBeVisible({ timeout: 12_000 });
  await riff.getByRole('button', { name: 'I played it clean at 46 BPM' }).click();
  // Ticking moves the loop up a rung, playing on.
  await expect(ladder.getByRole('radio', { name: /^57/ })).toBeChecked();
  await expect(ladder.getByRole('radio', { name: /^46.*ticked/ })).toBeVisible();
  await expect(page.locator('.xp b')).toHaveText('10');
  // Too easy: jump to 90% and tick it, and the rung skipped counts as clean too.
  await ladder.getByRole('radio', { name: /^68/ }).click();
  await expect(riff.getByRole('button', { name: 'Stop' })).toBeVisible();
  await riff.getByRole('button', { name: 'I played it clean at 68 BPM' }).click();
  await expect(ladder.getByRole('radio', { name: /^76/ })).toBeChecked();
  await expect(ladder.getByRole('radio', { name: /^57.*ticked/ })).toBeVisible();
  await riff.getByRole('button', { name: 'Stop' }).click();
  // Not finished till both riffs are at the record's tempo and a riff of your own is written.
  await expect(page.locator('.plan-list > li.done')).toHaveCount(0);
  await noSeriousA11y(page, 'rock step 1');
});

test('the tab turns its page to follow the playhead, and the lit column never changes size', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/rock/1');
  const riff = page.getByRole('region', { name: /Iron Man/ });
  const scroll = riff.locator('.tab-scroll');
  // Four bars are wider than the page: the last one starts out of sight.
  expect(await scroll.evaluate((el) => el.scrollWidth > el.clientWidth && el.scrollLeft === 0)).toBe(true);
  const widths = () => riff.locator('.tab-col').evaluateAll((cs) => cs.map((c) => c.getBoundingClientRect().width));
  const before = await widths();
  await riff.getByRole('radiogroup', { name: 'Loop' }).getByRole('radio', { name: 'Bar 4' }).click();
  await riff.getByRole('button', { name: 'Loop it at 46 BPM' }).click();
  const lit = riff.locator('.tab-col.playing');
  await expect(lit).toHaveCount(1, { timeout: 12_000 });
  // The tab scrolled by itself until the playing column is on screen, and the names stayed beside it.
  await expect.poll(() => scroll.evaluate((el) => el.scrollLeft), { timeout: 5_000 }).toBeGreaterThan(0);
  const inside = () =>
    scroll.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const c = el.querySelector('.tab-col.playing')?.getBoundingClientRect();
      return !!c && c.left >= box.left && c.right <= box.right;
    });
  await expect.poll(inside, { timeout: 5_000 }).toBe(true);
  // The string names sit outside the scroll, so they never move.
  expect(await riff.locator('.tab-names').evaluate((n) => n.closest('.tab-scroll'))).toBeNull();
  expect(await widths()).toEqual(before);
  await riff.getByRole('button', { name: 'Stop' }).click();
});

test('Step 1: write a riff in the Notebook, by tapping and by typing, and it counts for the step', async ({ page }) => {
  await page.goto('/rock/1');
  await page.getByRole('link', { name: 'Write it in the Notebook' }).click();
  await expect(page).toHaveURL(/\/notebook/);
  await expect(page.getByLabel('Written for')).toHaveValue('1');
  // Tap a power chord on the low E, 3rd fret: it lands in the first slot and the cursor moves on.
  const neck = page.locator('.nb-edit svg.fb').first();
  await neck.getByRole('button', { name: /^low E string, fret 3/ }).click();
  await expect(page.getByRole('option', { name: /Bar 1, beat 1: G5/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Bar 1, beat 1 and: empty/ })).toHaveAttribute('aria-selected', 'true');
  // Typing replaces the grid, after a check.
  await page.getByText('Type it instead').click();
  const box = page.getByLabel('The riff as tokens');
  await box.fill('E3p/4 mE0/8 E0 E5p/4');
  await page.getByRole('button', { name: 'Use what I typed' }).click();
  await expect(page.getByRole('alert')).toContainText('Bar 1 has 12 sixteenths, not 16');
  await box.fill('E3p/4 mE0/8 E0 E5p/2\nE6p/4 E5p E3p/2');
  await page.getByRole('button', { name: 'Use what I typed' }).click();
  await expect(page.getByRole('option', { name: /Bar 2, beat 1: B♭5/ })).toBeVisible();
  await page.getByLabel('Name').fill('First chug');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  await expect(page.getByRole('link', { name: /First chug.*Step 1, 2 bars, 100 BPM/ })).toBeVisible();
  await page.getByRole('button', { name: 'Play it at 100 BPM' }).click();
  const stop = page.locator('.nb-edit').getByRole('button', { name: 'Stop' });
  await expect(stop).toBeVisible();
  await stop.click();
  await noSeriousA11y(page, 'notebook');
  await page.goto('/rock/1');
  await expect(page.locator('.plan-list > li.done')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'First chug' })).toBeVisible();
});

test('a step still being written says so and names its songs', async ({ page }) => {
  await page.goto('/rock/4');
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.getByText('This step is being written.')).toBeVisible();
  await noSeriousA11y(page, 'rock step 4');
});

test('the Tuner opens on the tuning a riff asks for', async ({ page }) => {
  await page.goto('/tuner?tuning=dropD');
  await expect(page.getByRole('radio', { name: 'Drop D' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'low D', exact: true })).toBeVisible();
});
