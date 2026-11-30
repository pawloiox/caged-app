import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { noSeriousA11y, settled } from './helpers';

const ROUTES = [
  '/caged/1',
  '/caged/2',
  '/caged/3',
  '/caged/4',
  '/caged/5',
  '/explore',
  '/scales',
  '/scales?scale=lydian&key=6&p=4',
  '/scales?find=1',
  '/practice',
  '/train/shape',
  '/train/chord',
  '/train/roots',
  '/train/build',
  '/train/recall',
  '/train/octaves',
  '/train/ear',
  '/train/earhand',
  '/train/order',
  '/train/review',
  '/tuner',
  '/print?key=7',
  '/diagnostics',
];

for (const r of ROUTES) {
  test(`${r} renders without errors and passes axe`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(r);
    await expect(page.locator('h1')).toBeVisible();
    await noSeriousA11y(page, r);
    expect(errors).toEqual([]);
  });
}

test('dark theme passes axe too', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const r of ['/caged/3', '/caged/5', '/train/shape']) {
    await page.goto(r);
    await noSeriousA11y(page, 'dark ' + r);
  }
});

test('offline: the service worker serves the app', async ({ page, context }) => {
  await page.goto('/caged/1');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.goto('/explore');
  await expect(page.locator('h1')).toHaveText('Every chord, every shape');
  await context.setOffline(false);
});

test('audio timing is drift-free over 5 minutes at 140 BPM', async ({ page }) => {
  await page.goto('/diagnostics');
  await page.getByRole('button', { name: 'Run the 5-minute test' }).click();
  const res = page.getByTestId('timing-result');
  await expect(res).toContainText('beats', { timeout: 45_000 });
  const ms = Number(/Worst deviation: ([\d.]+) ms/.exec((await res.textContent()) ?? '')![1]);
  expect(ms).toBeLessThan(1);
  await expect(res).toContainText('700 beats');
});

test('the audio check reports what stops sound, and the app keeps one audio context', async ({ page }) => {
  await page.addInitScript(() => {
    const N = window.AudioContext;
    const w = window as unknown as { __ctx: AudioContext[] };
    w.__ctx = [];
    window.AudioContext = class extends N {
      constructor(o?: AudioContextOptions) {
        super(o);
        w.__ctx.push(this);
      }
    };
  });
  await page.goto('/diagnostics');
  const status = page.getByRole('table', { name: 'What this browser reports about sound' });
  await expect(status).toContainText('Not started yet');
  await page.getByRole('button', { name: 'Play a test note' }).click();
  await expect(status).toContainText('Running');
  await expect(page.getByTestId('sound-check')).toContainText('Sound is running.');
  // With the knob off, the check says so.
  await page.getByRole('button', { name: 'Sound on' }).click();
  await page.getByRole('button', { name: 'Play a test note' }).click();
  await expect(page.getByTestId('sound-check')).toContainText('The Sound knob is off in this browser.');
  await page.getByRole('button', { name: 'Sound off' }).click();
  // The timing run loads Tone, which opens a context of its own; only ours is left open.
  await page.getByRole('button', { name: 'Run the 5-minute test' }).click();
  await expect(page.getByTestId('timing-result')).toContainText('beats', { timeout: 45_000 });
  const open = await page.evaluate(
    () => (window as unknown as { __ctx: AudioContext[] }).__ctx.filter((c) => c.state !== 'closed').length,
  );
  expect(open).toBe(1);
});

test('v5 localStorage progress is imported', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(
        'caged-lab:progress',
        JSON.stringify({
          steps: { 'step-1': true },
          xp: 123,
          days: [],
          seen: { s1: ['C', 'A', 'G', 'E', 'D'] },
          stats: {},
          drills: {},
        }),
      );
      sessionStorage.setItem('seeded', '1');
    }
  });
  await page.goto('/caged/2');
  await expect(page.getByText('123', { exact: true })).toBeVisible();
  await page.locator('nav.neck').getByRole('button', { name: 'CAGED' }).click();
  await expect(
    page.getByRole('dialog', { name: 'CAGED' }).getByRole('link', { name: /Open chords.* Done\./ }),
  ).toBeVisible();
});

test('headings never skip a level', async ({ page }) => {
  for (const r of ['/caged/1', '/caged/3', '/caged/5', '/explore', '/scales', '/practice', '/train/shape', '/tuner']) {
    await page.goto(r);
    await expect(page.locator('h1')).toBeVisible();
    const res = await new AxeBuilder({ page }).withRules(['heading-order']).analyze();
    expect(res.violations.map((v) => `${r}: ${v.id}`)).toEqual([]);
  }
});

test('Practice and progress chips lay out as rows, not stacked bars', async ({ page }) => {
  await page.goto('/practice');
  const days = await page.getByRole('list', { name: 'Last 14 days' }).boundingBox();
  expect(days!.height).toBeLessThan(60);
  await page.goto('/caged/1');
  const chips = await page.getByRole('list', { name: 'Chords passed' }).boundingBox();
  expect(chips!.height).toBeLessThan(60);
  await page.goto('/caged/5');
  const zones = await page.getByRole('list', { name: 'Zones confirmed' }).boundingBox();
  expect(zones!.height).toBeLessThan(100);
});

test('exactly one live region on every page', async ({ page }) => {
  for (const r of [
    '/caged/1',
    '/caged/2',
    '/caged/3',
    '/caged/4',
    '/caged/5',
    '/explore',
    '/scales',
    '/scales?find=1',
    '/practice',
    '/train/shape',
    '/train/review',
    '/tuner',
  ]) {
    await page.goto(r);
    await expect(page.locator('h1')).toBeVisible();
    const n = await page
      .locator('[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"]')
      .count();
    expect(n, r).toBe(1);
  }
});

test('7th chords offer no linking drill (their forms do not always share a root)', async ({ page }) => {
  await page.goto('/explore?key=0&q=dom7');
  await expect(page.getByRole('radio', { name: '7th' })).toBeChecked();
  await expect(page.getByText('Linking drill')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Major' }).click();
  await expect(page.getByText('Linking drill')).toBeVisible();
});

test('no fret-cell label ends with a stray comma', async ({ page }) => {
  for (const r of ['/train/build', '/train/octaves', '/caged/1']) {
    await page.goto(r);
    await expect(page.locator('svg.fb').first()).toBeVisible();
    const bad = await page.$$eval('svg.fb .hit', (els) =>
      els.map((e) => e.getAttribute('aria-label') ?? '').filter((l) => /,\s*$/.test(l)),
    );
    expect(bad, r).toEqual([]);
  }
});

test('pearl inlays shimmer, and stay still with reduced motion', async ({ page }) => {
  await page.goto('/caged/3');
  await expect(page.locator('svg.fb g.pearl').first()).toBeAttached();
  expect(await page.locator('svg.fb animate, svg.fb animateTransform').count()).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('svg.fb g.pearl').first()).toBeAttached();
  expect(await page.locator('svg.fb animate, svg.fb animateTransform').count()).toBe(0);
});

test('the guitar drops in and the page settles under it when the site opens, not on page changes or with reduced motion', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/caged/3');
  const banner = page.getByRole('banner');
  const drops = () => banner.evaluate((el) => el.getAnimations().length);
  // It starts above the window: pause at the start and the neck is out of sight.
  await banner.evaluate((el) => {
    const a = el.getAnimations()[0]!;
    a.pause();
    a.currentTime = 100;
  });
  expect((await page.locator('nav.neck').boundingBox())!.y).toBeLessThan(-150);
  await banner.evaluate((el) => el.getAnimations()[0]!.finish());
  expect((await page.locator('nav.neck').boundingBox())!.y).toBeCloseTo(6, 0);
  // At rest the header has no transform (the fixed wood behind it depends on that).
  expect(await banner.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  // The page settles in as the guitar lands: the title waits, hidden, then falls into place.
  await expect(page.locator('main h1')).toHaveCSS('opacity', '1');
  await settled(page);
  // Moving between pages keeps the guitar and the page still.
  await page.waitForFunction(() => !('intro' in document.documentElement.dataset));
  await page.locator('nav.neck').getByRole('link', { name: 'Tuner' }).click();
  await expect(page).toHaveURL(/\/tuner$/);
  expect(await drops()).toBe(0);
  expect(await page.locator('main').evaluate((m) => m.getAnimations({ subtree: true }).length)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('h1')).toBeVisible();
  expect(await drops()).toBe(0);
  await expect(page.locator('main h1')).toHaveCSS('opacity', '1');
  expect(await page.locator('main').evaluate((m) => m.getAnimations({ subtree: true }).length)).toBe(0);
});

test('the wood theme is the default, and the light page stays available and accessible', async ({ page }) => {
  await page.goto('/caged/3');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'View and sound settings' }).click();
  await page.getByRole('radio', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('Escape');
  await noSeriousA11y(page, 'light /caged/3');
  // The choice holds on the next visit, from the very first paint.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('printing is on white paper without the navigation, whatever the theme', async ({ page }) => {
  await page.goto('/print?key=7');
  await expect(page.locator('h1')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('nav.neck')).toBeHidden();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(
    'rgb(255, 255, 255)',
  );
});

test('the navigation is a pinned guitar cut by the window: headstock home, steps and tools on the frets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/caged/3');
  const banner = page.getByRole('banner');
  // Measure the guitar at rest, after it has dropped in.
  await banner.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  // Headstock, neck and body sit on one line, the neck between the other two. The window's top edge cuts the
  // headstock at the spike of its tip, 6 px above the neck, and the headstock and body art hang from the neck's line.
  const head = await banner.locator('a.headstock .headstock-art').boundingBox();
  const neck = await page.locator('nav.neck').boundingBox();
  const body = await banner.locator('.gbody .body-art').boundingBox();
  expect(head!.x + head!.width).toBeLessThanOrEqual(neck!.x + 1);
  expect(body!.x).toBeLessThan(neck!.x + neck!.width);
  expect(neck!.y).toBeCloseTo(6, 0);
  expect(head!.y).toBeCloseTo(neck!.y - 80, 0);
  expect(body!.y).toBeCloseTo(neck!.y - 120, 0);
  // The controls sit off the art, in a strip below the neck.
  const controls = await banner.locator('.controls').boundingBox();
  expect(controls!.y).toBeGreaterThanOrEqual(neck!.y + neck!.height);
  // The guitar stays pinned while the page scrolls.
  // Retry the scroll: the page may still be growing (fretboards draw after load) when it is first asked.
  await expect
    .poll(() =>
      page.evaluate(() => {
        window.scrollTo(0, 600);
        return window.scrollY;
      }),
    )
    .toBeGreaterThan(300);
  expect((await page.locator('nav.neck').boundingBox())!.y).toBeCloseTo(6, 0);
  // Every fret is visible on a wide screen (nothing hidden under the body).
  const tuner = await page.locator('nav.neck').getByRole('link', { name: 'Tuner' }).boundingBox();
  expect(tuner!.x + tuner!.width).toBeLessThanOrEqual(body!.x + 60);
  // The rock course's steps are numbered pearls on a wide screen, named for screen readers and on hover.
  const step1 = page.locator('nav.neck').getByRole('link', { name: 'Step 1: Power chords (next up)' });
  await expect(step1).toHaveAttribute('title', 'Step 1: Power chords, next up');
  await expect(step1.locator('.inlay.up-next')).toBeVisible();
  // Sound toggles, and View opens the settings.
  const sound = banner.getByRole('button', { name: /Sound (on|off)/ });
  const before = await sound.getAttribute('aria-pressed');
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
  await banner.getByRole('button', { name: 'View and sound settings' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Theme' })).toBeVisible();
  await page.keyboard.press('Escape');
  await banner.getByRole('link', { name: 'CAGED Lab home' }).click();
  await expect(page).toHaveURL(/\/rock\/1$/);
});

test('scale library: 2NPS pentatonic boxes and 3NPS patterns, in any key, linkable and playable', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/caged/1');
  await page.locator('nav.neck').getByRole('button', { name: 'Scales' }).click();
  await page
    .getByRole('dialog', { name: 'Scales' })
    .getByRole('link', { name: /^Scale patterns/ })
    .click();
  await expect(page).toHaveURL(/\/scales$/);
  await expect(page.locator('h1')).toHaveText('Scale patterns');
  const board = page.locator('#scale-board svg.fb');
  // A minor pentatonic, pattern 1: the E-shape box at the 5th fret, two notes on each string.
  await expect(board).toHaveAttribute('aria-label', 'A minor pentatonic, pattern 1, frets 5–8');
  await expect(board.locator('.dot:not(.dim)')).toHaveCount(12);
  await expect(page.getByRole('table', { name: /E frets 5 8; A frets 5 7/ })).toBeVisible();
  // Pattern 3 is the C-shape box; the arrow key walks to the next box up the neck.
  await page.getByRole('radio', { name: '3, C-shape' }).click();
  await expect(board).toHaveAttribute('aria-label', 'A minor pentatonic, pattern 3, frets 9–13');
  await page.locator('h1').click();
  await page.keyboard.press('ArrowLeft');
  await expect(board).toHaveAttribute('aria-label', 'A minor pentatonic, pattern 2, frets 7–10');
  // Three per string: the seven-note scales, seven patterns of eighteen notes.
  await page.getByRole('radio', { name: 'Three (seven-note)' }).click();
  await page.getByRole('radio', { name: 'Dorian' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Pattern' }).getByRole('radio')).toHaveCount(7);
  await expect(board).toHaveAttribute('aria-label', 'A dorian, pattern 1, frets 5–10');
  await expect(board.locator('.dot:not(.dim)')).toHaveCount(18);
  await page.getByRole('radio', { name: 'C♯' }).click();
  await expect(board).toHaveAttribute('aria-label', /^C♯ dorian, pattern 1/);
  await expect(page).toHaveURL(/scale=dorian/);
  await expect(page).toHaveURL(/key=1/);
  // The rest of the neck can be hidden.
  await page.getByLabel('The rest of the neck').uncheck();
  await expect(board.locator('.dot.dim')).toHaveCount(0);
  // Play runs the pattern on the click, and Stop ends it.
  await page.getByRole('button', { name: /Play it up and down/ }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.getByRole('button', { name: /Play it up and down/ })).toBeVisible();
  // A link opens the same pattern.
  await page.goto('/scales?scale=harmonic-minor&key=9&p=7');
  await expect(board).toHaveAttribute('aria-label', /^A harmonic minor, pattern 7, /);
});

test('scale finder: tap notes on the neck and the scales holding them all are listed, closest first', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/scales');
  await page.getByRole('radio', { name: 'Find a scale' }).click();
  await expect(page).toHaveURL(/find=1/);
  await expect(page.locator('h1')).toHaveText('Find a scale');
  const cell = (s: number, f: number) => page.locator(`#find-board .hit[data-s="${s}"][data-f="${f}"]`);
  const now = page.locator('.finder-now');
  await expect(now).toContainText('Tap the notes you know');
  // A, then C: not enough to go on yet.
  await cell(0, 5).click();
  await cell(0, 8).click();
  await expect(now).toHaveText('You picked A and C. Pick one more note to narrow it down.');
  await expect(page.locator('.match')).toHaveCount(0);
  // A C D E G from the 5th fret: A minor pentatonic first (rooted on the lowest note), then C major pentatonic.
  for (const [s, f] of [
    [1, 5],
    [1, 7],
    [2, 5],
  ] as const)
    await cell(s, f).click();
  await expect(page.locator('.finder-head')).toHaveText('24 scales with A, C, D, E and G');
  const list = page.getByRole('radiogroup', { name: 'Matching scales' });
  await expect(list.getByRole('radio').first()).toHaveAccessibleName(/^A minor pentatonic.*Exactly these notes$/);
  await expect(list.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true');
  await expect(list.getByRole('radio').nth(1)).toHaveAccessibleName(/^C major pentatonic/);
  await expect(now).toHaveText('A minor pentatonic fits best, of the 24 scales listed below the neck.');
  // The picked notes are drawn solid, and the rest of the chosen scale faintly around them.
  await expect(page.locator('#find-board .dot:not(.dim)')).toHaveCount(5);
  expect(await page.locator('#find-board .dot.dim').count()).toBeGreaterThan(20);
  await expect(page.locator('.sr-only[role="status"]')).toHaveText(/A minor pentatonic fits best/);
  // Eight at first, and all on asking.
  await expect(list.getByRole('radio')).toHaveCount(8);
  await page.getByRole('button', { name: 'Show all 24' }).click();
  await expect(list.getByRole('radio')).toHaveCount(24);
  // Choosing another shows it on the neck, spelled its own way.
  await list.getByRole('radio', { name: /^D natural minor/ }).click();
  await expect(now).toHaveText('Showing D natural minor, one of the 24 scales listed below the neck.');
  await expect(list.getByRole('radio', { name: /^D natural minor/ })).toHaveAccessibleName(/Adds F and B♭/);
  // A root keeps only the scales on it.
  await page.getByRole('radiogroup', { name: 'Root' }).getByRole('radio', { name: 'C', exact: true }).click();
  await expect(page.locator('.finder-head')).toHaveText(/scales with C, D, E, G and A$/);
  await expect(list.getByRole('radio').first()).toHaveAccessibleName(/^C major pentatonic/);
  // Tapping a picked note takes it off.
  await cell(2, 5).click();
  await expect(page.locator('#find-board .dot:not(.dim)')).toHaveCount(4);
  // Learning the chosen scale opens its patterns.
  await page.getByRole('button', { name: 'Learn the C major pentatonic patterns' }).click();
  await expect(page).not.toHaveURL(/find=1/);
  await expect(page.locator('#scale-board svg.fb')).toHaveAttribute('aria-label', /^C major pentatonic, pattern 1/);
  // Back in the finder, the notes are still there, and Clear takes them all off.
  await page.getByRole('radio', { name: 'Find a scale' }).click();
  await expect(page.locator('#find-board .dot:not(.dim)')).toHaveCount(4);
  await page.getByRole('button', { name: 'Clear the notes' }).click();
  await expect(page.locator('#find-board .dot')).toHaveCount(0);
  await noSeriousA11y(page, 'scale finder');
});

test('Scales on the neck drops down its two pages, the patterns and the finder', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/scales?scale=dorian&key=2');
  await settled(page);
  const scales = page.locator('#site-nav').getByRole('button', { name: 'Scales' });
  const menu = page.getByRole('dialog', { name: 'Scales' });
  await expect(scales).toHaveAttribute('aria-current', 'page');
  // A mouse resting on it drops the menu down, without taking focus; leaving folds it away again.
  await scales.hover();
  await expect(menu).toBeVisible();
  await expect(scales).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.getByRole('link', { name: /^Scale patterns/ })).toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: /^Find a scale/ })).not.toHaveAttribute('aria-current', 'page');
  await expect(menu.getByRole('link', { name: /^Find a scale/ })).toHaveAccessibleName(/Tap the notes you know/);
  await page.mouse.move(700, 600);
  await expect(menu).toBeHidden();
  // A press opens it on its first page, Escape folds it back onto the fret.
  await scales.focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('link', { name: /^Scale patterns/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(scales).toBeFocused();
  // The finder, keeping the scale and key in hand; the menu folds away on the way.
  await scales.click();
  await menu.getByRole('link', { name: /^Find a scale/ }).click();
  await expect(page).toHaveURL(/\/scales\?scale=dorian&key=2&find=1$/);
  await expect(page.locator('h1')).toHaveText('Find a scale');
  await expect(menu).toBeHidden();
  // From another page, each goes to its own.
  await page.goto('/explore');
  await scales.click();
  await expect(scales).not.toHaveAttribute('aria-current', 'page');
  await menu.getByRole('link', { name: /^Find a scale/ }).click();
  await expect(page).toHaveURL(/\/scales\?find=1$/);
  await noSeriousA11y(page, 'scales nav menu');
});

test('the Scales menu unrolls from the neck, and simply appears with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/explore');
  await settled(page);
  const scales = page.locator('#site-nav').getByRole('button', { name: 'Scales' });
  const menu = page.locator('.nav-menu');
  await scales.click();
  await expect(menu).toBeVisible();
  expect(await menu.evaluate((e) => getComputedStyle(e).animationName)).toBe('nav-menu-in');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await scales.click();
  expect(await menu.evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
});

test('wide, short windows keep the neck on top; any screen taller than wide gets the Menu drawer', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 700 });
  await page.goto('/explore');
  await settled(page);
  await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
  const nav = page.locator('#site-nav');
  await expect(nav.getByRole('button', { name: 'Scales' })).toBeVisible();
  const box = await nav.boundingBox();
  // The neck runs across the page under the top row, not down the left edge.
  expect(box!.width).toBeGreaterThan(700);
  expect(box!.y).toBeLessThan(120);

  // A tablet or a window held upright, however wide: the neck stands up in the drawer.
  await page.setViewportSize({ width: 1024, height: 1366 });
  const menu = page.getByRole('button', { name: 'Menu' });
  await expect(menu).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Scales' })).not.toBeInViewport();
  await menu.click();
  await expect(nav.getByRole('button', { name: 'Scales' })).toBeVisible();
  await expect.poll(async () => Math.round((await nav.boundingBox())!.x + (await nav.boundingBox())!.width)).toBe(1024);
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
});

test('metronome: opened from the knob strip on any page, it plays on across pages and remembers its tempo', async ({
  page,
}) => {
  await page.goto('/scales');
  const knob = page.getByRole('button', { name: /^Metronome/ });
  await knob.click();
  const pop = page.getByRole('dialog', { name: 'Metronome' });
  await expect(pop).toBeVisible();
  await pop.getByRole('button', { name: 'Faster' }).click();
  await expect(pop.locator('.metro-bpm')).toHaveText('81 BPM');
  await pop.getByRole('radio', { name: '3' }).click();
  await expect(pop.locator('.metro-lights span')).toHaveCount(3);
  await pop.getByRole('button', { name: 'Start' }).click();
  // The beats light up in turn.
  await expect(pop.locator('.metro-lights span.on')).toHaveCount(1);
  await noSeriousA11y(page, 'metronome');
  await page.keyboard.press('Escape');
  await expect(pop).toBeHidden();
  await expect(knob).toHaveAccessibleName('Metronome, playing at 81 BPM');
  const mini = page.getByRole('region', { name: 'Now playing' });
  await expect(mini).toContainText('Metronome, 81 BPM');
  // Another page: it keeps playing.
  await page.getByRole('navigation', { name: 'Lessons and tools' }).getByRole('link', { name: 'Notebook' }).click();
  await expect(page).toHaveURL(/\/notebook$/);
  await expect(mini).toContainText('Metronome, 81 BPM');
  // A page's own playback takes over from it.
  await page.goto('/scales');
  await knob.click();
  await pop.getByRole('button', { name: 'Start' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Play it up and down/ }).click();
  await expect(knob).toHaveAccessibleName('Metronome');
  await page.getByRole('button', { name: /^Stop/ }).first().click();
  // Its tempo and beats per bar are kept for next time.
  await page.reload();
  await page.getByRole('button', { name: /^Metronome/ }).click();
  await expect(pop.locator('.metro-bpm')).toHaveText('81 BPM');
  await expect(pop.getByRole('radio', { name: '3' })).toHaveAttribute('aria-checked', 'true');
});

test('metronome: clicks in a browser whose audio listener lacks positionX…upZ (Firefox)', async ({ page }) => {
  await page.addInitScript(() => {
    // Firefox's AudioListener has only setPosition and setOrientation; Tone asserted the params and never started.
    for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'])
      delete (AudioListener.prototype as unknown as Record<string, unknown>)[k];
    const w = window as unknown as { clicks: number };
    w.clicks = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...a: Parameters<OscillatorNode['start']>) {
      w.clicks++;
      return start.apply(this, a);
    };
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/practice');
  await page.getByRole('button', { name: /^Metronome/ }).click();
  await page.getByRole('dialog', { name: 'Metronome' }).getByRole('button', { name: 'Start' }).click();
  // 80 BPM: a click every 0.75 s.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { clicks: number }).clicks))
    .toBeGreaterThanOrEqual(3);
  await expect(page.locator('.metro-lights span.on')).toHaveCount(1);
  expect(errors).toEqual([]);
});
