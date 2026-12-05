/**
 * The guides (#784), each crossed to a fake MIDI output while the band plays:
 * the two example guide panels, the energy on CC 74 and the section cue as a
 * program change, driven by the band's steps and sent stamped; and a guide
 * that is notes, the tonic, one note a bar on its row's channel.
 */
import { expect, test } from '@playwright/test';
import { listen, openCard, openStyle, solo, transport } from './audio.ts';

/** A message the fake output was sent, and the timestamp it was sent with, in ms. */
interface Sent {
  readonly data: number[];
  /** -1 where none was given. */
  readonly ms: number;
}

/** Where the app keeps its book of setups (`BOOK_KEY`). */
const BOOK_KEY = 'jambot:midi-setups';

/**
 * One setup with one output, the test's synth, and both example guides active and crossed to it from the band's
 * context: the energy on channel 3, the section cue on 4. Written out, as webmidi's `chooseDevice`, `withPanelActive`
 * and `withCrossing` make it, since the end-to-end runner can't load webmidi's sources.
 */
const GUIDED_BOOK = {
  version: 1,
  devices: {},
  defaults: { drums: {}, bend: 2, mpe: null, latency: 0 },
  setups: [
    {
      id: 's1',
      name: 'Setup 1',
      outputs: [{ key: 'o1', id: 'test-out', name: 'Test synth' }],
      plays: {},
      routes: { band: { 'panel:energy': { o1: 3 }, 'panel:section': { o1: 4 } } },
      clock: [],
      panels: ['energy', 'section'],
    },
  ],
  active: 's1',
};

/** The program the section cue sends for an intro: kind 0's, webmidi's `SECTION_PROGRAMS[0]`. */
const INTRO_PROGRAM = 0;

test('drives the energy guide and the section cue while the band plays, stamped, at most one message a step', async ({
  page,
}) => {
  await page.addInitScript(
    ({ key, book }) => {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, book);
      const sent: { data: number[]; ms: number }[] = [];
      const port = {
        id: 'test-out',
        name: 'Test synth',
        send: (data: ArrayLike<number>, ms?: number) =>
          void sent.push({ data: [...Array.from(data)], ms: ms ?? -1 }),
      };
      const access = {
        inputs: new Map(),
        outputs: new Map([[port.id, port]]),
        onstatechange: null,
      };
      Object.assign(navigator, { requestMIDIAccess: () => Promise.resolve(access) });
      Object.assign(window, { midiSent: sent });
    },
    { key: BOOK_KEY, book: JSON.stringify(GUIDED_BOOK) },
  );
  const errors = await listen(page);
  await solo(page);
  await openCard(page, 'Sound');
  // (a setup with a device chosen connects on load)
  await expect(page.getByText('MIDI connected: 0 inputs, 1 output.')).toBeVisible();
  await page.getByRole('button', { name: 'Start the band' }).click();
  await expect(transport(page).getByText(/Intro 1\/8/)).toBeVisible({ timeout: 5000 });
  // (the energy moved while it plays: the bars composed from then on state another, and the guide glides to it)
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('1');
  await page.waitForTimeout(10_000);
  const sent = await page.evaluate(() => (window as unknown as { midiSent: Sent[] }).midiSent);
  const energy = sent.filter((m) => m.data[0] === 0xb2 && m.data[1] === 74);
  const cues = sent.filter((m) => m.data[0] === 0xc3);
  // (the energy guide follows the bar's energy: sent as it changes, never two to a step, and gliding)
  expect(new Set(energy.map((m) => m.data[2])).size).toBeGreaterThan(1);
  // (each sent stamped: a time given, not sent at once)
  expect([...energy, ...cues].every((m) => m.ms >= 0)).toBe(true);
  // (a step at 240 bpm, faster than any style plays: two messages closer than it would be two to a step)
  const shortestStep = 60_000 / 240 / 4;
  for (let i = 1; i < energy.length; i++) {
    expect(energy[i]!.ms - energy[i - 1]!.ms).toBeGreaterThanOrEqual(shortestStep - 1);
    expect(Math.abs(energy[i]!.data[2]! - energy[i - 1]!.data[2]!)).toBeLessThanOrEqual(8);
  }
  // (the section cue: the intro's program, once, at the band's first step; the next section is bars away)
  expect(cues.map((m) => m.data)).toEqual([[0xc3, INTRO_PROGRAM]]);
  expect(errors).toEqual([]);
});

test('sends an active tonic guide to the output its row crosses: one note a bar, on the bar, its tonic over 60 (#784)', async ({
  page,
}) => {
  const book = {
    ...GUIDED_BOOK,
    setups: [
      {
        ...GUIDED_BOOK.setups[0]!,
        routes: { band: { 'guide:g1': { o1: 5 } } },
        panels: [],
      },
    ],
  };
  // (the first visit's library, its tonic guide, g1, on in the one setup)
  const guides = {
    version: 1,
    guides: [{ id: 'g1', name: 'Tonic', fragment: 'tonic_guide', reference: 60, hold: false }],
    active: { s1: ['g1'] },
  };
  await page.addInitScript(
    ({ key, book, guides }) => {
      if (localStorage.getItem(key) === null) {
        localStorage.setItem(key, book);
        localStorage.setItem('jambot:guides', guides);
      }
      const sent: { data: number[]; ms: number }[] = [];
      const port = {
        id: 'test-out',
        name: 'Test synth',
        send: (data: ArrayLike<number>, ms?: number) =>
          void sent.push({ data: [...Array.from(data)], ms: ms ?? -1 }),
      };
      const access = {
        inputs: new Map(),
        outputs: new Map([[port.id, port]]),
        onstatechange: null,
      };
      Object.assign(navigator, { requestMIDIAccess: () => Promise.resolve(access) });
      Object.assign(window, { midiSent: sent });
    },
    { key: BOOK_KEY, book: JSON.stringify(book), guides: JSON.stringify(guides) },
  );
  const errors = await listen(page);
  await solo(page);
  await openCard(page, 'Sound');
  await expect(page.getByText('MIDI connected: 0 inputs, 1 output.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Tonic in this setup' })).toBeChecked();
  await page.getByRole('button', { name: 'Start the band' }).click();
  await expect(transport(page).getByText(/Intro 1\/8/)).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(8000);
  const sent = await page.evaluate(() => (window as unknown as { midiSent: Sent[] }).midiSent);
  const ons = sent.filter((m) => m.data[0] === 0x94 && m.data[2]! > 0);
  // (a few bars in 8 s, each one note: the tonic, 60 to 71, stamped)
  expect(ons.length).toBeGreaterThanOrEqual(2);
  for (const m of ons) {
    expect(m.data[1]).toBeGreaterThanOrEqual(60);
    expect(m.data[1]).toBeLessThanOrEqual(71);
    expect(m.ms).toBeGreaterThanOrEqual(0);
  }
  // (one a bar: the gaps between them alike, within a few ms, and no two in one bar)
  const gaps = ons.slice(1).map((m, i) => m.ms - ons[i]!.ms);
  for (const gap of gaps) expect(Math.abs(gap - gaps[0]!)).toBeLessThan(5);
  expect(gaps[0]!).toBeGreaterThan(1000);
  // (and nothing on any other channel: no part is crossed to this output)
  expect(
    sent.filter((m) => m.data[0]! >= 0x80 && m.data[0]! < 0xf0 && (m.data[0]! & 15) !== 4),
  ).toEqual([]);
  expect(errors).toEqual([]);
});
