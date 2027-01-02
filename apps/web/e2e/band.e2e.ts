import { type Page, expect, test } from '@playwright/test';
import {
  LEAD,
  CLICK,
  FRAME,
  type Start,
  VOICE,
  askForMeter,
  isClick,
  level,
  listen,
  onsets,
  openCard,
  openStyle,
  playsThroughCells,
  solo,
  starts,
  workers,
  showView,
  transport,
} from './audio.ts';

/** Where each onset falls after the first, in steps, as the fraction of a step: each heard on its frame, so two frames apart at most. */
const phases = (times: number[], bpm: number) =>
  times.map((t) => {
    const steps = (t - times[0]!) / (15 / bpm);
    return Math.abs(steps - Math.round(steps * 3) / 3) < (2 * FRAME) / (15 / bpm)
      ? Math.round((steps - Math.floor(steps + 1e-6)) * 3) / 3
      : NaN;
  });

/**
 * How long, in milliseconds, a start may take to reach the second bar at Synth-pop's 108 bpm: the count-in's bar and
 * the first, 4.4 s, after the rig compiles; 5 s was missed on a loaded runner (#810), so 10.
 */
const WARM_START = 10_000;
const start = (page: Page) => page.getByRole('button', { name: 'Start the band' }).click();

/**
 * The onsets once more than 8 have sounded, waiting up to 10 s for them: the
 * count is what the band played, not how much time the page got.
 */
const playing = async (page: Page) => {
  await expect
    .poll(async () => (await onsets(page)).length, { timeout: 10_000 })
    .toBeGreaterThan(8);
  return onsets(page);
};

test('counts in, plays, follows on screen, and stops on a cadence, without an error', async ({
  page,
}) => {
  const errors = await listen(page);
  await solo(page);
  await expect(transport(page).getByText('Ready')).toBeVisible();
  // Swing jazz at full energy: the ride rings 0.45 s, so only the fade on
  // the halt can silence what is scheduled within 300 ms. The fade falls
  // with a time constant of 30 ms, so by then it leaves about e^-10 of the
  // level; a ride started up to 120 ms after it would still ring near 0.005.
  await openStyle(page);
  await page.getByRole('radio', { name: 'Swing jazz' }).click();
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await start(page);
  // Only the plan says where in its section the bar heard is: the song map
  // names the intro before anything is heard.
  await expect(transport(page).getByText('Intro 1/8')).toBeVisible();
  await expect(transport(page).getByText('Intro 2/8')).toBeVisible({ timeout: 5000 });
  let loudest = 0;
  for (let i = 0; i < 100 && loudest < 0.01; i++) {
    loudest = Math.max(loudest, await level(page));
    await page.waitForTimeout(20);
  }
  expect(loudest).toBeGreaterThan(0.01);
  // Four workers play: the ticker's, the one the band's section texts are built in (#406), the ear the band hears itself
  // in (#495), and cells' player the synth renders in (#802).
  expect(await workers(page)).toEqual({ running: 4, made: 4 });
  // Stop asks the band to end: it plays on, closes on a cadence, and halts
  // by itself, within two bars and a ring (some 4 s at 148 bpm).
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(transport(page).getByText('Ending · stop again to stop now')).toBeVisible();
  await expect(transport(page).getByText('Ready')).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(300);
  expect(await level(page)).toBeLessThan(0.0005);
  // All end with the song but the synth's, which is the page's for as long as it plays.
  expect(await workers(page)).toEqual({ running: 1, made: 4 });
  expect(errors).toEqual([]);
});

test('counts a bar in on the drums, whether the click is on or not, and the band comes in on the beat after it', async ({
  page,
}) => {
  await listen(page);
  await solo(page);
  await start(page);
  // Synth-pop, 108 bpm: a beat is 60 / 108 s, and a bar of them comes first, the drummer's count on the rim (#646).
  await expect(transport(page).getByText(/^Count-in/)).toBeVisible();
  // What sounded first is the count-in, read once the band is in, on the audio clock, so a loaded machine that reads
  // late (#449) reads the same: four onsets a beat apart, then the band's first a beat after the last.
  await expect
    .poll(async () => (await onsets(page)).length, { timeout: 10_000 })
    .toBeGreaterThan(4);
  const times = await onsets(page);
  const counted = times.slice(0, 4);
  const beat = 60 / 108;
  counted.slice(1).forEach((t, i) => expect(t - counted[i]!).toBeCloseTo(beat, 3));
  expect(times[4]! - counted[3]!).toBeCloseTo(beat, 3);
  // The metronome's click sounds none of it: the count is the drummer's.
  expect((await starts(page)).some(isClick)).toBe(false);
  await expect(transport(page).getByText(/^Count-in/)).toBeHidden();
});

test('stops at once when stopped again, or in the count-in', async ({ page }) => {
  await listen(page);
  await solo(page);
  await start(page);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(transport(page).getByText('Ready')).toBeVisible({ timeout: 1000 });
  // What started is the count-in's alone, the drummer's (#646): at most its four beats, a beat apart, and no note of the song.
  const counted = await onsets(page);
  expect(counted.length).toBeLessThanOrEqual(4);
  counted.slice(1).forEach((t, i) => expect(t - counted[i]!).toBeCloseTo(60 / 108, 3));
  await start(page);
  await expect(transport(page).getByText('Intro 1/8')).toBeVisible({ timeout: 5000 });
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(transport(page).getByText('Ending · stop again to stop now')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(transport(page).getByText('Ready')).toBeVisible({ timeout: 1000 });
  await page.waitForTimeout(300);
  expect(await level(page)).toBeLessThan(0.0005);
});

test('plays every event once', async ({ page }) => {
  await listen(page);
  await solo(page);
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await start(page);
  // (a note is read once it is heard, not as it is laid: the count-in's bar, and two of the song's)
  await page.waitForTimeout(4500);
  // A kick is cells' kit's `bd`, and a snare its `sd`: two of either at one instant would be an event played twice.
  const all = await starts(page);
  for (const kind of [VOICE.kick, VOICE.snare]) {
    const times = all.filter((s) => s.kind === kind).map((s) => s.when);
    expect(times.length).toBeGreaterThan(0);
    expect(new Set(times).size).toBe(times.length);
  }
});

/**
 * How far a note heard may lie from its time, MIDI's (#802): 1 ms, the bound today's timing checks hold a beat to
 * (#367). Cells' player starts a key on the frame at or after its time, so a note is heard within a frame of it where
 * it reached the player before the player had rendered its frame: pressed at least `LEAD` ahead of the context's clock.
 * One pressed later, where the page stalled past it, is heard as late as it was pressed, as MIDI sends it then. And
 * where the worklet played quanta late, as silence (a rig's compile, yggi/cells#1188), the notes the player had laid
 * are heard late by them: those are counted, up to `LATE_QUANTA` over the 8 bars.
 */
const ONSET_BOUND = 0.001;
/** The render quanta the worklet may play late over 8 bars: 32, 93 ms of silence at 44.1 kHz, a few restyles' worth under the checks' load. */
const LATE_QUANTA = 32;

for (const [preset, bpm] of [
  ['Synth-pop', 108],
  ['Swing jazz', 148],
] as const)
  test(`sounds every note pressed in time within ${ONSET_BOUND * 1000} ms of its time, MIDI's, or late by the quanta played late, over 8 bars of ${preset} (#802)`, async ({
    page,
  }) => {
    const errors = await listen(page);
    await solo(page);
    await openStyle(page);
    await page.getByRole('radio', { name: preset }).click();
    await page.getByRole('slider', { name: /Energy/ }).fill('100');
    await start(page);
    // A bar of 4/4 is 240 / bpm s: eight of them after the count-in's, and a second for the last to be heard.
    await page.waitForTimeout(((9 * 240) / bpm + 1) * 1000);
    const all = await starts(page);
    const asked = all.filter((s) => s.asked !== null);
    expect(asked.length).toBeGreaterThan(64);
    // Every note heard is one the band asked for: none the synth plays of its own.
    expect(asked).toHaveLength(all.length);
    const inTime = asked.filter((s) => s.ahead! >= LEAD);
    // (the band's notes are pressed a lookahead ahead, 0.12 s less a tick: most of them in time, whatever the load)
    expect(inTime.length, 'the notes pressed in time').toBeGreaterThan(asked.length / 2);
    const late = all.at(-1)!.late;
    expect(late, 'the quanta the worklet played late').toBeLessThanOrEqual(LATE_QUANTA);
    // (late by whole quanta, 128 frames each, as many as were played late over the run at most: the probe counts a
    // late quantum when the worklet reports it, which can come after the notes it delayed are heard)
    const quanta = (s: (typeof all)[number]) => Math.round(((s.sounded - s.asked!) * 44100) / 128);
    const out = inTime.filter(
      (s) =>
        Math.abs(s.sounded - s.asked!) > ONSET_BOUND &&
        !(
          quanta(s) <= late &&
          Math.abs(s.sounded - s.asked! - (quanta(s) * 128) / 44100) <= ONSET_BOUND
        ),
    );
    const first = asked[0]!.asked!;
    expect(
      out.map(
        (s) =>
          `${s.kind} at ${(s.asked! - first).toFixed(3)} s, ${((s.sounded - s.asked!) * 1000).toFixed(2)} ms, pressed ${(s.ahead! * 1000).toFixed(0)} ms ahead, ${s.late} quanta late by then`,
      ),
      `the notes of ${inTime.length} pressed in time (of ${asked.length}) heard out by more than ${ONSET_BOUND * 1000} ms, ${late} quanta late`,
    ).toEqual([]);
    expect(errors).toEqual([]);
  });

test('starts and stops on a quick double click, and leaves nothing running', async ({ page }) => {
  await listen(page);
  await solo(page);
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Start the band"]',
    )!;
    button.click();
    button.click();
  });
  await page.waitForTimeout(500);
  await expect(transport(page).getByText('Ready')).toBeVisible();
  expect(await starts(page)).toEqual([]);
  // Nothing but the synth's own worker, cells' player, which the page keeps once it has made it.
  expect((await workers(page)).running).toBeLessThanOrEqual(1);
});

test('plays a straight preset on the 16th grid', async ({ page }) => {
  await listen(page);
  await solo(page);
  // At energy 100 the repository's meter nearest Synth-pop leans on the 16ths: 4/4 asked for stays straight (#375).
  await askForMeter(page, '4/4');
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await start(page);
  const times = await playing(page);
  // Synth-pop: 108 bpm, no swing.
  expect(new Set(phases(times, 108))).toEqual(new Set([0]));
});

test('on the radio by default, the band wanders its style by itself a section at a time, plays on, and drifts on from a preset chosen (#313, #627)', async ({
  page,
}) => {
  const errors = await listen(page);
  await solo(page);
  await openStyle(page);
  await page.getByRole('slider', { name: 'Entropy' }).fill('100');
  const axes = ['Syncopation', 'Harmony', 'Bite'];
  const values = () =>
    Promise.all(axes.map((name) => page.getByRole('slider', { name, exact: true }).inputValue()));
  const opening = await values();
  await expect(page.getByRole('slider', { name: 'Radio drift' })).toHaveValue('100');
  await start(page);
  await playing(page);
  // Synth-pop opens the song: the first section is the style tuned in at.
  await expect(page.locator('details[aria-label="Style"] summary')).toContainText(
    'Radio · Playing Synth-pop',
  );
  // A section is 8 bars (17.8 s at 108 bpm); three axes of a walk at entropy 1 step 8 to 10 % each.
  await expect
    .poll(async () => (await values()).join() !== opening.join(), { timeout: 60_000 })
    .toBe(true);
  const sounded = (await onsets(page)).length;
  await expect
    .poll(async () => (await onsets(page)).length, { timeout: 10_000 })
    .toBeGreaterThan(sounded);
  await page.getByRole('radio', { name: 'Techno' }).click();
  await expect(page.getByRole('slider', { name: 'Radio drift' })).toHaveValue('100');
  await expect(page.locator('details[aria-label="Style"] summary')).toContainText('Radio · ');
  expect(errors).toEqual([]);
});

test('swings a swung preset into triplet 8ths (T4)', async ({ page }) => {
  await listen(page);
  await solo(page);
  await openStyle(page);
  await page.getByRole('radio', { name: 'Swing jazz' }).click();
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await start(page);
  await playing(page);
  // Swing jazz: 148 bpm, full triplet swing. The offbeat 8th lies 2/3 of a
  // step late, which a 16th shuffle never plays, and every onset is on a
  // third of a step. Whether the band's first onsets hold an offbeat 8th
  // depends on what it composes first (#416), so the check waits for one,
  // up to 8 s (about 5 bars), and then reads every onset so far.
  await expect
    .poll(async () => phases(await onsets(page), 148).includes(2 / 3), { timeout: 8000 })
    .toBe(true);
  expect(phases(await onsets(page), 148).filter(Number.isNaN)).toEqual([]);
});

test('clicks the band’s own beats, and the swing moves its offbeats to the band’s (#166)', async ({
  page,
}) => {
  await listen(page);
  await solo(page);
  await openStyle(page);
  await page.getByRole('radio', { name: 'Swing jazz' }).click();
  await openCard(page, 'Metrum');
  await page.getByRole('button', { name: 'Click' }).click();
  // The click sounds the pulses alone to begin with: the eighths between them are asked for.
  await page.getByRole('radio', { name: 'Eighths', exact: true }).click();
  await start(page);
  await page.waitForTimeout(8000);
  const all = await starts(page);
  // The click tells its weights apart by its voice: the downbeat's, the other pulses', and the eighths' between.
  const at = (kind: string) =>
    all
      .filter((s) => s.kind === kind)
      .map((s) => s.when)
      .sort((x, y) => x - y);
  const pulses = [...at(CLICK.downbeat), ...at(CLICK.pulse)].sort((x, y) => x - y);
  const offbeats = at(CLICK.subdivision);
  expect(pulses.length).toBeGreaterThan(8);
  expect(offbeats.length).toBeGreaterThan(8);
  // Swing jazz: 148 bpm, so a pulse lasts four steps, 60 / 148 s, and the
  // offbeat eighth lies 2/3 of the way to the next, as the band's ride does.
  const beat = 60 / 148;
  pulses.slice(1).forEach((t, i) => expect(t - pulses[i]!).toBeCloseTo(beat, 3));
  for (const t of offbeats) {
    const before = pulses.filter((p) => p < t).at(-1);
    if (before !== undefined) expect((t - before) / beat).toBeCloseTo(2 / 3, 2);
  }
});

test('clicks the pulses and not the “and”, until the eighths are asked for', async ({ page }) => {
  await listen(page);
  await solo(page);
  await openCard(page, 'Metrum');
  await page.getByRole('button', { name: 'Click' }).click();
  await start(page);
  await page.waitForTimeout(8000);
  const clicks = (await starts(page)).filter(isClick);
  expect(clicks.length).toBeGreaterThan(8);
  expect(clicks.filter((s) => s.kind === CLICK.subdivision)).toEqual([]);
  // Synth-pop: 108 bpm, a pulse every four steps, the downbeat's click first in each bar of four.
  const beat = 60 / 108;
  const times = clicks.map((s) => s.when).sort((x, y) => x - y);
  times.slice(1).forEach((t, i) => expect(t - times[i]!).toBeCloseTo(beat, 3));
  expect(clicks.filter((s) => s.kind === CLICK.downbeat)).toHaveLength(
    Math.ceil(clicks.length / 4),
  );
});

/** The downbeats the 7/8 check waits for: eight of the song's, about the 14 s it once waited (the count-in is the drummer's, #646). */
const BARS_OF_7_8 = 8;

test('plays a section of 7/8 on bars of 14 steps: the click on its three pulses, the band on the same steps (#262)', async ({
  page,
}) => {
  await listen(page);
  await solo(page);
  await openCard(page, 'Metrum');
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const before = await height();
  await page.getByRole('radio', { name: '7/8', exact: true }).click();
  // The metrum says 7/8, and nothing shifts the layout for it.
  await expect(page.locator('details[aria-label="Metrum"] summary .sub')).toContainText('7/8');
  expect(await page.locator('details[aria-label="Metrum"] svg.ruler circle.mark').count()).toBe(14);
  expect(Math.abs((await height()) - before)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Click' }).click();
  await start(page);
  // Bars laid, not a span of time (#470): eight of the song's, waiting up to 30 s for them.
  const isDownbeat = (s: Start) => s.kind === CLICK.downbeat;
  await expect
    .poll(async () => (await starts(page)).filter(isDownbeat).length, { timeout: 30_000 })
    .toBeGreaterThanOrEqual(BARS_OF_7_8);
  const all = await starts(page);
  // Synth-pop: 108 in 4/4, which 7/8 counts as 92.571 of its three beats, the felt tempo kept (#367):
  // a step is 15 / 108 s, and a bar of 7/8 holds 14 of them: pulses at 0, 6 and 10.
  const step = 15 / 108;
  const clicks = all.filter(isClick);
  expect(clicks.filter((s) => s.kind === CLICK.subdivision)).toEqual([]);
  const downbeats = clicks
    .filter((s) => s.kind === CLICK.downbeat)
    .map((s) => s.when)
    .sort((x, y) => x - y);
  // The song's first downbeat is the first: the count-in, a bar of 7/8 as well, is the drummer's, on the same grid.
  expect(downbeats.length).toBeGreaterThanOrEqual(BARS_OF_7_8);
  downbeats.slice(1).forEach((t, i) => expect(t - downbeats[i]!).toBeCloseTo(14 * step, 3));
  const pulses = clicks
    .filter((s) => s.kind === CLICK.pulse)
    .map((s) => s.when)
    .sort((x, y) => x - y);
  // Two pulses follow each downbeat, the last bar perhaps not yet laid whole.
  expect(pulses.length).toBeGreaterThanOrEqual(2 * downbeats.length - 2);
  expect(pulses.length).toBeLessThanOrEqual(2 * downbeats.length);
  pulses.forEach((t, i) => {
    const bar = downbeats[Math.floor(i / 2)]!;
    expect(t - bar).toBeCloseTo((i % 2 === 0 ? 6 : 10) * step, 3);
  });
  // The band is on the same grid: every note of it falls on a step of a bar of 14, none past the bar, and every bar
  // of the song laid whole, from the first after the first downbeat to the last before the latest, has notes.
  const band = [...new Set(all.filter((s) => !isClick(s)).map((s) => s.when))].sort(
    (x, y) => x - y,
  );
  for (const t of band) {
    const steps = (t - downbeats[0]!) / step;
    expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-3);
  }
  const whole = downbeats.slice(1, -1);
  for (const [i, bar] of whole.entries())
    expect(
      band.filter((t) => t >= bar - 1e-3 && t < bar + 14 * step - 1e-3).length,
      `bar ${i + 1}`,
    ).toBeGreaterThan(0);
  // And the click and the band agree: a drum is struck with each click's downbeat. Any of the kit, since a found drum
  // bar plays whole (#656), and in 7/8 about one song in six finds `quiet_pulse`, which is claves and no kick.
  const pitched: readonly string[] = [VOICE.bass, VOICE.pad, VOICE.stab, VOICE.lead];
  const drums = all.filter((s) => !isClick(s) && !pitched.includes(s.kind)).map((s) => s.when);
  const struck = downbeats.filter((d) => drums.some((k) => Math.abs(k - d) < 1e-3));
  expect(struck.length).toBeGreaterThan(downbeats.length / 2);
  // And the band plays its bars of 7/8 through cells, no bar a gap (#432).
  await playsThroughCells(page);
});

test('plays a section of 6/8 at the bpm it states, counted in its dotted quarters: each beat 60 / bpm long, within 1 ms (#367)', async ({
  page,
}) => {
  await listen(page);
  await solo(page);
  await openCard(page, 'Metrum');
  await page.getByRole('radio', { name: '6/8', exact: true }).click();
  // Synth-pop's 108 in 4/4 is 72 dotted quarters in 6/8: the felt tempo kept, the number converted once.
  const stated = page.locator('details[aria-label="Metrum"] summary .main');
  await expect(stated).toHaveText('72 BPM');
  const bpm = Number((await stated.textContent())!.replace(' BPM', ''));
  await page.getByRole('button', { name: 'Click' }).click();
  await start(page);
  // The click sounds each beat of the song: the downbeat and the dotted quarter after it.
  const clicks = async () => (await starts(page)).filter(isClick).map((s) => s.when);
  await expect.poll(async () => (await clicks()).length, { timeout: 15_000 }).toBeGreaterThan(8);
  const beats = (await clicks()).sort((x, y) => x - y);
  beats.slice(1).forEach((t, i) => expect(Math.abs(t - beats[i]! - 60 / bpm)).toBeLessThan(1e-3));
  // And the band plays its bars of 6/8 through cells, no bar a gap (#432).
  await playsThroughCells(page);
});

test('plays the full band: bass, chords and lead beside the drums', async ({ page }) => {
  await listen(page);
  await solo(page);
  // Deep house: a groove with harmony, and energy enough for the lead.
  await openStyle(page);
  await page.getByRole('radio', { name: 'Deep house' }).click();
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await start(page);
  // The intro is 8 bars; the lead joins after it, at 122 bpm about 16 s in,
  // and the count-in is 2 s before that.
  await page.waitForTimeout(24000);
  const all = (await starts(page)).filter((s) => !isClick(s));
  const midi = (f: number | null) =>
    f !== null &&
    Math.abs(12 * Math.log2(f / 440) + 69 - Math.round(12 * Math.log2(f / 440) + 69)) < 1e-6;
  // The bass: cells' bass voice on a MIDI note in 28–57: a found line counts from E1 (`lineFloor`, #656), its own from A1.
  const bass = all.filter((s) => s.kind === VOICE.bass);
  expect(bass.length).toBeGreaterThan(0);
  for (const s of bass) {
    expect(midi(s.frequency)).toBe(true);
    const note = Math.round(12 * Math.log2(s.frequency! / 440) + 69);
    expect(note).toBeGreaterThanOrEqual(28);
    expect(note).toBeLessThanOrEqual(57);
  }
  // The chords: the pad's voice or the stab's, each on a MIDI note.
  const chords = all.filter((s) => s.kind === VOICE.pad || s.kind === VOICE.stab);
  expect(chords.length).toBeGreaterThan(0);
  for (const s of chords) expect(midi(s.frequency)).toBe(true);
  // The lead: its voice on a MIDI note in 60–86.
  const lead = all.filter((s) => s.kind === VOICE.lead);
  expect(lead.length).toBeGreaterThan(0);
  for (const s of lead) {
    const note = Math.round(12 * Math.log2(s.frequency! / 440) + 69);
    expect(note).toBeGreaterThanOrEqual(60);
    expect(note).toBeLessThanOrEqual(86);
  }
});

test('takes a motif typed on the computer keys, and the lead plays it back from the bar after next (#79)', async ({
  page,
}) => {
  const errors = await listen(page);
  await solo(page);
  // At energy 0 the repository's meter nearest Synth-pop is 6/8: 4/4 asked for keeps the steps below (#375).
  await askForMeter(page, '4/4');
  // At energy 0 the lead rests on its own, so a lead note the band plays is the motif.
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('0');
  await openCard(page, 'Muse');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await start(page);
  await expect(transport(page).getByText('Intro 2/8')).toBeVisible({ timeout: WARM_START });
  // Synth-pop at 108 bpm: a step is 15 / 108 s. Three notes four steps apart, in one bar.
  const step = 15 / 108;
  for (const key of ['a', 'd', 'g']) {
    await page.keyboard.down(key);
    await page.waitForTimeout(60);
    await page.keyboard.up(key);
    await page.waitForTimeout(step * 4 * 1000 - 60);
  }
  await expect(page.getByText(/: Took a 3-note motif from the computer keys\./)).toBeVisible({
    timeout: 8000,
  });
  // The lead's line is under the tracks' headline while the lead is selected.
  await expect(page.locator('details[aria-label="Band"] summary .sub')).toContainText(
    /Lead is playing the motif from the computer keys, heard in bar \d+\./,
    { timeout: 8000 },
  );
  await page.waitForTimeout(3000);

  // The lead's voice: the first three are the keys played along, at once;
  // the rest are the band's, on the grid.
  const squares = (await starts(page)).filter((s) => s.kind === VOICE.lead).map((s) => s.when);
  const along = squares.slice(0, 3);
  const band = squares.slice(3);
  expect(band.length).toBeGreaterThanOrEqual(4);
  const steps = (a: number, b: number) => (b - a) / step;
  const typed = [steps(along[0]!, along[1]!), steps(along[1]!, along[2]!)];
  for (const [i, gap] of [steps(band[0]!, band[1]!), steps(band[1]!, band[2]!)].entries()) {
    expect(Math.abs(gap - Math.round(gap))).toBeLessThan((2 * FRAME) / step);
    expect(Math.abs(gap - typed[i]!)).toBeLessThan(1.5);
  }
  // It plays whole in every bar: the next bar starts it again, a bar later.
  expect(Math.abs(steps(band[0]!, band[3]!) - 16)).toBeLessThan((2 * FRAME) / step);
  expect(errors).toEqual([]);
});

/**
 * The other inputs a melody comes from. Each is played as a player plays
 * it: the on-screen keys pressed, and a MIDI keyboard's messages arriving
 * on an input the page listens to (Web MIDI stood in for, since a headless
 * browser has no ports).
 */
const INPUTS: {
  name: string;
  source: string;
  ready(page: Page): Promise<void>;
  play(page: Page, note: number, on: boolean): Promise<unknown>;
}[] = [
  {
    name: 'the on-screen keys',
    source: 'the on-screen keys',
    ready: (page) => showView(page, 'Melody'),
    // A real pointer at the key's middle: the keys find the key under a finger by where it is.
    play: async (page, note, on) => {
      if (!on) return page.mouse.up();
      const box = await page
        .getByRole('group', { name: 'On-screen keyboard' })
        .getByRole('button', { name: { 69: 'A4', 72: 'C5', 76: 'E5' }[note]!, exact: true })
        .boundingBox();
      await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height * 0.8);
      return page.mouse.down();
    },
  },
  {
    name: 'a MIDI keyboard',
    source: 'Test keyboard',
    ready: async (page) => {
      await openCard(page, 'Sound');
      await page.getByRole('button', { name: 'Connect', exact: true }).click();
      // The input is a row of the patch: what it plays is what the Muse hears it as (yggi/webmidi#43).
      await page
        .getByRole('row', { name: /Test keyboard/ })
        .getByRole('combobox', { name: /^What Test keyboard plays/ })
        .selectOption('lead');
    },
    play: (page, note, on) =>
      page.evaluate(
        (bytes) => (window as unknown as { midiIn(b: number[]): void }).midiIn(bytes),
        on ? [0x90, note, 100] : [0x80, note, 0],
      ),
  },
];

for (const input of INPUTS)
  test(`takes a motif played on ${input.name}, and the lead plays it from the bar after next (#79)`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const port = { id: 'test-in', name: 'Test keyboard', onmidimessage: null } as {
        id: string;
        name: string;
        onmidimessage: ((event: { data: Uint8Array }) => void) | null;
      };
      const access = {
        inputs: new Map([[port.id, port]]),
        outputs: new Map(),
        onstatechange: null,
      };
      Object.assign(navigator, { requestMIDIAccess: () => Promise.resolve(access) });
      Object.assign(window, {
        midiIn: (bytes: number[]) => port.onmidimessage?.({ data: new Uint8Array(bytes) }),
      });
    });
    const errors = await listen(page);
    await solo(page);
    // At energy 0 the repository's meter nearest Synth-pop is 6/8: 4/4 asked for keeps the steps below (#375).
    await askForMeter(page, '4/4');
    await openStyle(page);
    await page.getByRole('slider', { name: /Energy/ }).fill('0');
    await input.ready(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await start(page);
    await expect(transport(page).getByText('Intro 2/8')).toBeVisible({ timeout: WARM_START });
    // Synth-pop at 108 bpm: three notes four steps apart, in one bar.
    const step = 15 / 108;
    for (const note of [69, 72, 76]) {
      await input.play(page, note, true);
      await page.waitForTimeout(60);
      await input.play(page, note, false);
      await page.waitForTimeout(step * 4 * 1000 - 60);
    }
    // The Muse is the Cells view's: shown once the keys have played, so they stay in view while they do.
    await openCard(page, 'Muse');
    const took = page.getByText(
      new RegExp(`Bar (\\d+): Took a 3-note motif from ${input.source}\\.`),
    );
    await expect(took).toBeVisible({ timeout: 8000 });
    const heard = /Bar (\d+):/.exec((await took.textContent()) ?? '')![1];
    await expect(page.locator('details[aria-label="Band"] summary .sub')).toContainText(
      `Lead is playing the motif from ${input.source}, heard in bar ${heard}.`,
      { timeout: 8000 },
    );
    // The lead's lane credits the same motif, in the player's colour, while a bar shown played it (#183).
    await showView(page, 'Mix');
    await expect(
      page
        .getByRole('group', { name: 'Band grid' })
        .getByText(`from ${input.source}, bar ${heard}`),
    ).toBeVisible({ timeout: 8000 });
    expect(errors).toEqual([]);
  });

test('offers a melodic scale within the style’s reach, and the keyboard marks it (#209)', async ({
  page,
}) => {
  const errors = await listen(page);
  await solo(page);
  const scales = page.getByRole('radiogroup', { name: 'Melodic scale' });
  /** The on-screen keys marked with a dot. */
  const marked = async () => {
    await showView(page, 'Melody');
    const keys = page.getByRole('group', { name: 'On-screen keyboard' }).getByRole('button');
    const names: string[] = [];
    for (const button of await keys.all())
      if ((await button.getAttribute('class'))?.split(' ').includes('dot'))
        names.push((await button.getAttribute('aria-label')) ?? '');
    return names;
  };
  /** Pull the key's section down, where it isn't. */
  const unfold = async () => {
    await openCard(page, 'Key');
    await expect(scales).toBeVisible();
  };
  // Techno's harmony reaches the plain scale alone.
  await openStyle(page);
  await page.getByRole('radio', { name: 'Techno' }).click();
  await unfold();
  await expect(scales.getByRole('radio', { name: 'plain' })).toBeChecked();
  await expect(scales.getByRole('radio', { name: 'pentatonic' })).toBeDisabled();
  await expect(scales.getByRole('radio', { name: 'blues' })).toBeDisabled();
  // Lo-fi hip hop's reaches the blues. Stopped, a pick is what the band opens on.
  await openStyle(page);
  await page.getByRole('radio', { name: 'Lo-fi hip hop' }).click();
  await unfold();
  await expect(scales.getByRole('radio', { name: 'blues' })).toBeEnabled();
  // A minor from C4 to E5: C D E F G A B, twice but for the last B, F and G.
  expect(await marked()).toHaveLength(17 - 7);
  await unfold();
  await scales.getByRole('radio', { name: 'pentatonic' }).click();
  await expect(scales.getByRole('radio', { name: 'pentatonic' })).toBeChecked();
  await expect(page.locator('details[aria-label="Key"] summary .sub')).toContainText(
    '· pentatonic',
  );
  await expect.poll(marked).toEqual(['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5']);
  expect(errors).toEqual([]);
});

test('keeps the preset segments inside the style card, four to a row, at 760 px and at 360 px (#217, #517)', async ({
  page,
}) => {
  await listen(page);
  for (const width of [760, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await solo(page);
    await openStyle(page);
    const card = (await page.locator('details[aria-label="Style"]').boundingBox())!;
    const segments = await page
      .getByRole('radiogroup', { name: 'Genre presets' })
      .getByRole('radio')
      .all();
    expect(segments).toHaveLength(24);
    const rows = new Set<number>();
    for (const segment of segments) {
      const box = (await segment.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(card.x);
      expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width);
      rows.add(Math.round(box.y));
    }
    // (cells' library of styles, #596: the prototype's eight, Electro swing and Spooky (#517), Kinderlied, Acid, Happy
    // hardcore, Elektro and Dark ambient (cells v0.23.0), the eight of cells v0.24.0, and Pop (cells v0.31.0), rows of four)
    expect(rows.size).toBe(6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
});

test('keeps the shell’s regions and every card the size they are while the band plays, so nothing moves, at 390 x 844 and 360 x 740', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await listen(page);
  for (const [width, height] of [
    [390, 844],
    [360, 740],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await solo(page);
    // The song's view, whose cards follow the band.
    await showView(page, 'Song');
    const seen = new Map<string, Set<number>>();
    const sample = async () => {
      const sizes = await page.evaluate(() => {
        const box = (e: Element | null) => (e ? e.getBoundingClientRect().height : -1);
        const regions: [string, number][] = [
          ['transport', box(document.querySelector('.transport'))],
          ['drawer', box(document.querySelector('nav[aria-label="Drawer"]'))],
          ['views', box(document.querySelector('[role="tablist"][aria-label="Views"]'))],
        ];
        const cards = [...document.querySelectorAll('details.card')].map(
          (card): [string, number] => [card.getAttribute('aria-label')!, box(card)],
        );
        return [...regions, ...cards];
      });
      for (const [name, h] of sizes)
        seen.set(name, (seen.get(name) ?? new Set()).add(Math.round(h)));
    };
    await sample();
    await start(page);
    // Some 20 s: past the first chords, and past the section change at bar 8.
    for (let t = 0; t < 70; t++) {
      await page.waitForTimeout(300);
      await sample();
    }
    expect(seen.size).toBeGreaterThanOrEqual(8);
    // Rounding may move a box by a pixel; anything more is the layout shifting.
    for (const [name, heights] of seen)
      expect(
        Math.max(...heights) - Math.min(...heights),
        `${name} at ${width} x ${height}`,
      ).toBeLessThanOrEqual(1);
    // The page itself never scrolls: the shell owns the viewport.
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    ).toBeLessThanOrEqual(0);
  }
});

test('says what is coming in the title bar, under the transport and over the riders, covering no view, at 390 x 844 and 844 x 390', async ({
  page,
}) => {
  await listen(page);
  for (const [width, height] of [
    [390, 844],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await solo(page);
    const cue = page.getByRole('status', { name: 'Cue' });
    const views = page.getByRole('tabpanel').first();
    const at = async () => ({
      cue: (await cue.boundingBox())!,
      head: (await transport(page).boundingBox())!,
      drawer: (await page.getByRole('navigation', { name: 'Drawer' }).boundingBox())!,
      view: (await views.boundingBox())!,
    });
    const before = await at();
    await start(page);
    // The count-in is a cue: it shows in its row, and the row didn't grow for it.
    await expect(cue).toContainText(/./, { timeout: 4000 });
    const during = await at();
    const size = `${width} x ${height}`;
    expect(during.cue.height, size).toBe(before.cue.height);
    expect(during.view.y, size).toBe(before.view.y);
    // Under the transport, and above everything a view shows.
    expect(during.cue.y, size).toBeGreaterThanOrEqual(during.head.y + during.head.height - 1);
    expect(during.cue.y + during.cue.height, size).toBeLessThanOrEqual(during.view.y + 1);
    if (width < height)
      expect(during.cue.y + during.cue.height, size).toBeLessThanOrEqual(during.drawer.y + 1);
    await page.getByRole('button', { name: 'Stop' }).click();
  }
});

test('puts the views on a rail at the left of a phone on its side, at 844 x 390 and 667 x 375', async ({
  page,
}) => {
  await listen(page);
  for (const [width, height] of [
    [844, 390],
    [667, 375],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await solo(page);
    const views = (await page.getByRole('tablist', { name: 'Views' }).boundingBox())!;
    const head = (await transport(page).boundingBox())!;
    const drawer = (await page.getByRole('navigation', { name: 'Drawer' }).boundingBox())!;
    expect(views.x, `${width} x ${height}`).toBeLessThan(2);
    expect(views.width).toBeLessThanOrEqual(80);
    expect(views.height).toBeGreaterThan(height - 2);
    // The riders sit beside the transport, on its row.
    expect(head.height).toBeLessThanOrEqual(56);
    expect(Math.abs(drawer.y - head.y)).toBeLessThan(8);
    expect(drawer.x).toBeGreaterThan(head.x + head.width - 1);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    ).toBeLessThanOrEqual(0);
  }
});

test('the loop button repeats the section heard, bar for bar, every note written and every onset where it fell in the section before (#628)', async ({
  page,
}) => {
  // 24 bars at 108 bpm, 53 s, after the count-in.
  test.setTimeout(120_000);
  const errors = await listen(page);
  await solo(page);
  // The radio off, so the tempo holds and a bar plays again in the time it first took.
  await openStyle(page);
  await page.getByRole('slider', { name: 'Radio drift' }).fill('0');
  await start(page);
  await playing(page);
  const events = () => page.evaluate(() => window.jambot!.played().events);
  const lastBar = async () => Math.max(-1, ...(await events()).map((e) => e.bar));
  // At 108 bpm a bar is 2.2 s: tap in the second section, before its last bar is composed.
  await expect.poll(lastBar, { timeout: 30_000 }).toBeGreaterThanOrEqual(9);
  expect(await lastBar()).toBeLessThan(14);
  const loop = page.getByRole('button', { name: 'Loop', exact: true });
  await loop.click();
  await page.getByRole('button', { name: 'Repeat once' }).click();
  await expect(loop).toHaveText('repeat');
  await expect.poll(lastBar, { timeout: 40_000 }).toBeGreaterThanOrEqual(24);
  await expect(loop).toHaveText('loop');
  const played = await events();
  const bars = (from: number) =>
    played
      .filter((e) => e.bar >= from && e.bar < from + 8)
      .sort((a, b) => a.seconds - b.seconds || a.note - b.note || a.part.localeCompare(b.part));
  const first = bars(8);
  const again = bars(16);
  // What is written plays again; the performer draws its feel (a velocity, a length) for each bar it plays, as a repeat sign is played.
  const written = ({ bar, part, step, note }: (typeof played)[number]) => ({
    bar: bar % 8,
    part,
    step,
    note,
  });
  expect(first.length).toBeGreaterThan(20);
  expect(again.map(written)).toEqual(first.map(written));
  // Every onset falls the same time after the first's: the section, 8 bars later, within 1 ms.
  const shift = again[0]!.seconds - first[0]!.seconds;
  const spread = again.map((e, i) => Math.abs(e.seconds - first[i]!.seconds - shift));
  expect(Math.max(...spread)).toBeLessThan(0.001);
  expect(errors).toEqual([]);
});

test('the looper plays the last 2 bars again, every note and onset as they fell, until let go (#629)', async ({
  page,
}) => {
  // 22 bars at 108 bpm, 49 s, after the count-in.
  test.setTimeout(120_000);
  const errors = await listen(page);
  await solo(page);
  await openStyle(page);
  await page.getByRole('slider', { name: 'Radio drift' }).fill('0');
  await start(page);
  await playing(page);
  const events = () => page.evaluate(() => window.jambot!.played().events);
  const lastBar = async () => Math.max(-1, ...(await events()).map((e) => e.bar));
  await expect.poll(lastBar, { timeout: 30_000 }).toBeGreaterThanOrEqual(5);
  const loop = page.getByRole('button', { name: 'Loop', exact: true });
  const two = page.getByRole('button', { name: 'Loop the last 2 bars' });
  await loop.click();
  await two.click();
  await expect(loop).toHaveText('2 bars');
  const tapped = await lastBar();
  await expect.poll(lastBar, { timeout: 40_000 }).toBeGreaterThanOrEqual(tapped + 10);
  await loop.click();
  await expect(two).toHaveAttribute('aria-pressed', 'true');
  await two.click();
  await expect(loop).toHaveText('loop', { timeout: 15_000 });
  const played = await events();
  // The window is the two bars before the first bar played again: find it by the first bar whose notes repeat two bars on, every two bars after.
  const barOf = (bar: number) =>
    played
      .filter((e) => e.bar === bar)
      .sort((a, b) => a.seconds - b.seconds || a.note - b.note || a.part.localeCompare(b.part));
  const written = ({ part, step, note }: (typeof played)[number]) => ({ part, step, note });
  const same = (a: number, b: number) =>
    JSON.stringify(barOf(a).map(written)) === JSON.stringify(barOf(b).map(written));
  const from = [...Array(6).keys()]
    .map((i) => tapped - 2 + i)
    .find((bar) => same(bar, bar + 2) && same(bar + 1, bar + 3) && same(bar, bar + 4))!;
  expect(from).toBeDefined();
  for (let lap = 1; lap <= 3; lap++)
    for (const i of [0, 1]) {
      const first = barOf(from + i);
      const again = barOf(from + i + 2 * lap);
      expect(again.map(written)).toEqual(first.map(written));
      expect(first.length).toBeGreaterThan(0);
      // Each note falls where it fell in its bar, within 1 ms: the shift is the laps' bars.
      const shift = again[0]!.seconds - first[0]!.seconds;
      const spread = again.map((e, n) => Math.abs(e.seconds - first[n]!.seconds - shift));
      expect(Math.max(...spread)).toBeLessThan(0.001);
    }
  expect(errors).toEqual([]);
});
