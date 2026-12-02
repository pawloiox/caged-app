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
  await expect(riff.locator('.ts-playing')).toHaveCount(1, { timeout: 12_000 });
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

test('the tab is engraved in lines that wrap, and the playing beat is lit without moving a note', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/rock/1');
  const riff = page.getByRole('region', { name: /Iron Man/ });
  const score = riff.locator('.score');
  const lines = score.locator('g[data-sys]');
  // It is laid out once its width is known.
  await expect(score.locator('.ts-num').first()).toBeAttached();
  const wide = await lines.count();
  // Frets on the lines, in the svg's own units, so scrolling the page doesn't count as moving.
  const frets = () =>
    score
      .locator('.ts-num')
      .evaluateAll((ns) => ns.map((n) => (n as SVGGraphicsElement).getBBox()).map((r) => [r.x, r.y].map(Math.round)));
  const before = await frets();
  expect(before.length).toBeGreaterThan(8);
  // The rhythm is written under the staff, and the first line carries the time and the tempo.
  await expect(score.locator('.ts-meter')).toHaveCount(1);
  await expect(score.getByText('♩ = 76')).toHaveCount(1);
  await riff.getByRole('radiogroup', { name: 'Loop' }).getByRole('radio', { name: 'Bar 2' }).click();
  await riff.getByRole('button', { name: 'Loop it at 46 BPM' }).click();
  await expect(riff.locator('.ts-playing')).toHaveCount(1, { timeout: 12_000 });
  // The band is on screen and over bar 2's line.
  await expect(riff.locator('.ts-playing')).toBeInViewport();
  expect(await frets()).toEqual(before);
  await riff.getByRole('button', { name: 'Stop' }).click();
  // A phone has room for fewer bars a line: the same tab takes more lines, and never scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => lines.count()).toBeGreaterThan(wide);
  expect(await score.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
});

test('Step 1: write a riff in the Notebook, by tapping and by typing, and it counts for the step', async ({ page }) => {
  await page.goto('/rock/1');
  await page.getByRole('link', { name: 'Write it in the Notebook' }).click();
  await expect(page).toHaveURL(/\/notebook/);
  await expect(page.getByLabel('Written for')).toHaveValue('1');
  // Tap a power chord on the low E, 3rd fret: it lands in the first slot and the cursor moves on.
  const neck = page.locator('.nb-edit svg.fb').first();
  await neck.getByRole('button', { name: /^low E string, fret 3/ }).click();
  await expect(page.getByRole('option', { name: /Bar 1, beat 1: G5/ })).toBeAttached();
  // A new note takes the length chosen, an eighth: the rest of the bar is rests, and the cursor is on the next one.
  await expect(page.getByRole('option', { name: /Bar 1, beat 1 and: rest, an eighth/ })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // On the keyboard: back a beat, make it a quarter, a dotted one, then palm-mute it; and undo the mute.
  const tab = page.getByRole('listbox', { name: /The riff as tab/ });
  await tab.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('+');
  await page.keyboard.press('.');
  await expect(page.getByRole('option', { name: /Bar 1, beat 1: G5, a dotted quarter/ })).toBeAttached();
  await expect(page.getByRole('button', { name: 'Dotted' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('p');
  await expect(page.getByRole('option', { name: /Bar 1, beat 1: palm-muted G5/ })).toBeAttached();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('option', { name: /Bar 1, beat 1: G5/ })).toBeAttached();
  // Frets typed onto a string: up to the G string, 1 then 2 makes the 12th fret, at the length last chosen; then a
  // bend, pressed twice for a full one.
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  await page.keyboard.press('b');
  await page.keyboard.press('b');
  await expect(
    page.getByRole('option', { name: /Bar 1, beat 2 and: .*G string fret 12, bent a whole step/ }),
  ).toBeAttached();
  await expect(page.getByRole('button', { name: 'Bend, full' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.score').getByText('full')).toBeVisible();
  // Typing replaces the tab, after a check.
  await page.getByText('Type it instead').click();
  const box = page.getByLabel('The riff as tokens');
  await expect(box).toHaveValue(/^E3\+A5\/4\. G12b2\/4\. /);
  await box.fill('E3p/4 mE0/8 E0 E5p/4');
  await page.getByRole('button', { name: 'Use what I typed' }).click();
  await expect(page.getByRole('alert')).toContainText('Bar 1 has 12 sixteenths, not 16');
  await box.fill('E3p/4 mE0/8 E0 E5p/2\nE6p/4 E5p E3p/2');
  await page.getByRole('button', { name: 'Use what I typed' }).click();
  await expect(page.getByRole('option', { name: /Bar 2, beat 1: B♭5/ })).toBeAttached();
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
  // Riffs already written in for a step that is not built yet are named with the songs still planned.
  await page.goto('/rock/2');
  const songs = page.getByRole('region', { name: 'Coming next' }).getByRole('listitem');
  await expect(songs).toHaveText([
    'Black Night, main riff (Deep Purple)',
    'Beat It, main riff (Michael Jackson)',
    'Black or White (Michael Jackson)',
  ]);
});

test('the Tuner opens on the tuning a riff asks for', async ({ page }) => {
  await page.goto('/tuner?tuning=dropD');
  await expect(page.getByRole('radio', { name: 'Drop D' })).toBeChecked();
  await expect(page.getByRole('button', { name: 'low D', exact: true })).toBeVisible();
});
