/**
 * The radio soak (#399): the built app left on the radio at an entropy, in
 * Playwright's Chromium, for some minutes, and how the band played through
 * cells read off the dev readout (`window.jambot.shadow`) at the end: its
 * gaps, its texts' timing and cost, and the events dropped late.
 * Not one of the end-to-end checks (`*.e2e.ts`): a measurement, run by hand
 * against a served build, in the background, and printed as JSON.
 *
 *     pnpm --filter @jambot/web build && pnpm --filter @jambot/web preview --port 4320 &
 *     pnpm soak --minutes 30 --entropy 0.3
 *
 * `pnpm soak` waits for the heavy runs' lock (`tooling/heavy.ts`), which `pnpm e2e` takes too, so no other
 * soak or end-to-end run on the machine shares its audio clock's cores.
 *
 * `--url` names another address, and `--every` how often, in minutes, a line of progress is printed.
 *
 * `--session` soaks a session (#446): a host on the radio and one client,
 * joined before the song over the tabs' lobby, each page at the address. It
 * prints both readouts, and at the end sets every event the client's outputs
 * played against the host's (`compareSession`), read off each page a minute
 * at a time (`window.jambot.played`), as it keeps only the latest, with the
 * steps each page's transport laid and those its clock passed unlaid, and
 * the events each dropped late (`timing`). The session's bound (#462) is that
 * every event both played is the same and every event a page lacks is one it
 * dropped late (`sessionBreaks`), and that the host counts no bar its client
 * told it it lacked, none of them late (`window.jambot.lacked`, version 2's
 * `lacked`, #553, `lackedBreaks`): it exits with 1 where it breaks.
 *
 * The homeostat (#495) leans the host's entropy, and its song is read off
 * the readout too (`window.jambot.homeostat`, `hearingSummary`): the page's
 * cost a bar, a recognition's cost in the first minute and the last, the
 * sections inside the band, the reversals per four sections and the
 * readings that came late. `--no-homeostat` opens each page with
 * `?homeostat=off`, so the band plays at the players' entropy, unleaned:
 * the run the controller is set beside.
 *
 * `--profile` watches each page's ticks and main thread, and traces the
 * garbage collector, to say what overlapped each tick that dropped events
 * late (`late-ticks.ts`), and how loaded the machine was, a minute at a time.
 */

import { cpus, loadavg } from 'node:os';
import { type Page, chromium } from '@playwright/test';
import { hearingSummary } from '../src/hearing.ts';
import {
  type DroppedEvent,
  type PlayedEvent,
  compareSession,
  lackedBreaks,
  sessionBreaks,
} from '../src/played.ts';
import { host, join, joined, openStyle, solo, state } from './audio.ts';
import {
  GC_CATEGORIES,
  collections,
  lateTicks,
  markPage,
  placeOf,
  readWatch,
  watchTicks,
} from './late-ticks.ts';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
};
const minutes = Number(arg('minutes', '30'));
const entropy = Number(arg('entropy', '0.3'));
const every = Number(arg('every', '5'));
const homeostat = !process.argv.includes('--no-homeostat');
const url = `${arg('url', 'http://localhost:4320/')}${homeostat ? '' : '?homeostat=off'}`;
const session = process.argv.includes('--session');
const profile = process.argv.includes('--profile');

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext();
if (profile) await context.addInitScript(watchTicks);
const errors: string[] = [];
const open = async () => {
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  return page;
};
const page = await open();
const client = session ? await open() : null;
if (profile) await browser.startTracing(undefined, { categories: GC_CATEGORIES });
const marks = profile
  ? {
      host: await markPage(page, 'soak-host'),
      client: client ? await markPage(client, 'soak-client') : null,
    }
  : null;
/** The machine's load, a minute at a time: other agents' runs share it. */
const load: number[] = [];
if (client) {
  await host(page, 'soak');
  await join(client, 'soak', 'Ada');
  await joined(page, 'Ada');
} else await solo(page);
await openStyle(page);
await page.getByRole('slider', { name: 'Entropy' }).fill(String(Math.round(entropy * 100)));
await page.getByRole('slider', { name: 'Radio drift' }).fill('100');
await page.getByRole('button', { name: 'Start the band' }).click();
if (client) await state(client).filter({ hasText: 'host playing' }).waitFor({ state: 'attached' });
const started = Date.now();
const readout = (p: Page) => p.evaluate(() => window.jambot!.shadow);
/** The host's homeostat, none where it is off. */
const leaning = () => page.evaluate(() => window.jambot!.homeostat);
/** The last bar the host's ear had heard after the first minute, and after the minute before the last: what its cost is set apart by. */
const heardBy = { first: -1, last: Infinity };
const lastHeard = async () => (await leaning())?.costs.at(-1)?.bar ?? -1;
const leaned = async () => {
  const r = await leaning();
  return r && hearingSummary(r, heardBy.first, heardBy.last);
};

/** Each page's events, read a minute at a time from where the last read ended. */
const played = new Map<Page, { events: PlayedEvent[]; next: number; late: DroppedEvent[] }>();
const gather = async () => {
  load.push(loadavg()[0]!);
  for (const p of client ? [page, client] : []) {
    const kept = played.get(p) ?? { events: [], next: 0, late: [] };
    const read = await p.evaluate((from) => window.jambot!.played(from), kept.next);
    played.set(p, { events: [...kept.events, ...read.events], next: read.next, late: read.late });
  }
};
const steps = async (p: Page) => {
  const { laid, missed, lateEvents, ticks } = await p.evaluate(() => window.jambot!.timing);
  return { laid, missed, lateEvents, longestTick: ticks.most };
};
const summary = async (p: Page) => {
  const r = await readout(p);
  return {
    steps: await steps(p),
    from: r.from,
    gaps: r.gaps,
    texts: r.texts,
    played: r.played,
    wire: r.wire,
    buildCompile: r.cost.buildCompile,
    main: r.cost.main,
    arrival: r.arrival,
  };
};
for (let minute = 1; minute <= minutes; minute++) {
  await page.waitForTimeout(60_000);
  await gather();
  if (minute === 1) heardBy.first = await lastHeard();
  if (minute === minutes - 1) heardBy.last = await lastHeard();
  if (minute % every !== 0) continue;
  const line: Record<string, unknown> = { minutes: (Date.now() - started) / 60_000 };
  if (client)
    Object.assign(line, {
      host: await summary(page),
      client: await summary(client),
      lacked: await page.evaluate(() => window.jambot!.lacked),
    });
  else Object.assign(line, await summary(page));
  line.homeostat = await leaned();
  console.log(JSON.stringify(line));
}
const end = async (p: Page) => ({ ...(await readout(p)), text: undefined, steps: await steps(p) });
/** What overlapped each page's ticks that dropped events late, with the collector's trace set beside. */
const profiled = async () => {
  if (!marks) return null;
  const trace = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: Parameters<typeof placeOf>[0];
  };
  const events = trace.traceEvents;
  // A clock both pages share: the trace's, in seconds from the host's mark.
  const origin = placeOf(events, 'soak-host', marks.host);
  const of = async (p: Page, name: string, at: number | null) => {
    const place = at === null ? null : placeOf(events, name, at);
    const watch = await readWatch(p);
    const toCommon = (t: number) =>
      place && origin ? (t + place.offset - origin.offset - marks.host) / 1000 : t / 1000;
    return { place, ...lateTicks(watch, place && collections(events, place), toCommon) };
  };
  return {
    host: await of(page, 'soak-host', marks.host),
    client: client ? await of(client, 'soak-client', marks.client) : null,
    machine: { cpus: cpus().length, load1: load },
  };
};
if (client) {
  const [mine, theirs] = [played.get(page)!, played.get(client)!];
  const compared = compareSession(mine.events, theirs.events, {
    host: mine.late,
    client: theirs.late,
  });
  // The bars the host counts its client told it it lacked, by why: 0 in all, and 0 late.
  const lacked = await page.evaluate(() => window.jambot!.lacked);
  const breaks = [...sessionBreaks(compared), ...lackedBreaks(lacked)];
  const [hosted, followed] = [await end(page), await end(client)];
  console.log(
    JSON.stringify({
      host: hosted,
      client: followed,
      session: {
        ...compared,
        played: { host: mine.events.length, client: theirs.events.length },
        lateEvents: { host: hosted.steps.lateEvents, client: followed.steps.lateEvents },
        lacked,
        breaks,
      },
      homeostat: await leaned(),
      profile: await profiled(),
      errors,
    }),
  );
  if (breaks.length > 0) process.exitCode = 1;
} else {
  const r = await end(page);
  console.log(
    JSON.stringify({
      ...r,
      homeostat: await leaned(),
      profile: await profiled(),
      errors: [...r.errors, ...errors],
    }),
  );
}
await browser.close();
