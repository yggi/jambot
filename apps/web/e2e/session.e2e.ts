import { type Page, expect, test } from '@playwright/test';
import {
  type ClockJump,
  admitByCode,
  ask,
  askForMeter,
  type Heard,
  LEAD,
  type Stall,
  clockJumps,
  heard,
  holdAudio,
  listen,
  networkReadings,
  masterCalls,
  openStyle,
  stalls,
  openCard,
  showView,
  transport,
  host,
  join,
  joined,
  listed,
  openSession,
  sessionAgrees,
  sessionCard,
  playsThroughCells,
  state,
  useLobby,
  useName,
} from './audio.ts';

/**
 * Host and client mode across two pages of one browser, over the tabs'
 * BroadcastChannel lobby and over the lobby server: what the client
 * sounds, against what the host sounds, on the clock both pages share.
 */

/**
 * Each check's time limit: the checks that wait for both pages to play `BARS_COMPARED` bars take 28 to 30 s on CI,
 * at Playwright's default limit of 30 s (#810), so twice that. A check that needs longer sets its own.
 */
test.describe.configure({ timeout: 60_000 });

/** The lobby server `playwright.config.ts` starts. */
const LOBBY = 'ws://localhost:4319';

/** Ends a session on purpose, past the question that asks whether to. */
const end = async (page: Page, button: string, sure: string) => {
  await openSession(page);
  await page.getByRole('button', { name: button }).click();
  await page.getByRole('button', { name: sure }).click();
};

/** What sounded: its kind and frequency, which tell the voices apart, and when it was heard. */
const sounded = async (page: Page) =>
  (await heard(page)).filter((h): h is Heard & { heard: number } => h.heard !== null);

/** How long, in milliseconds, before a jump of a page's clock what is heard can already be out: a lookahead and an output's latency. */
const AHEAD = 150;
/**
 * How long after a jump the client's clock follows it: a jump on the host
 * is followed by the host's output pair within three ticks, told with the
 * next answer (`PING_EVERY.steady`), and played by from the client's next
 * tick, after the lookahead scheduled at the old skew. One on the client
 * is followed sooner, within its own three ticks.
 */
const SETTLE = 500;
/**
 * The smallest jump, in milliseconds, an output pair tells from drift: two
 * bounds of its readings (`OUTPUT.paired`) and `OUTPUT.jumped`. A smaller
 * one it slews away, `OUTPUT.slew` a tick of 25 ms: 10 ms a second (T8).
 */
const TOLD = 2;
const SLEWED = 10 / 1000;
/**
 * How far apart, in milliseconds, the two pages may sound a note once
 * settled: T8's bound in one browser, half a round trip of about a
 * millisecond, and each output pair's bound and slew (`OUTPUT.paired`,
 * `OUTPUT.slew`), 0.75 ms each.
 */
const IN_STEP = 2.5;
/**
 * The client's best round trip, in milliseconds, that `IN_STEP` assumes.
 * Its network offset is good only to half its best round trip lately
 * (`CLOCK`'s pings), and on a busy machine, as the host starts, that is
 * 10 to 16 ms for the first second the client plays: a note may be out by
 * half of what that trip is past this (#509).
 */
const TRIP = 1;
/**
 * How long after a jump of the host's clock, in milliseconds, a move of the client's skew may be its following: the
 * longest seen was 356 ms, a steady ping and late timers on a busy machine (#592). A move later than this is not it.
 */
const FOLLOWS = 2000;
/**
 * How long, in milliseconds, a test holds a page's audio: 40 ms jumps its
 * clock by some 30, and 80 by some 70, past the 50 ms within which a
 * note is taken for the host's. Held on the host, the client plays by
 * the old skew until the next answer, so a wide hold there puts notes
 * that far out every time.
 */
const HOLDS = { some: 40, wide: 80 } as const;
/**
 * How long, in milliseconds, a test stalls a page's main thread, so its
 * transport drops what the stall passes (T1). The transport schedules
 * `LOOKAHEAD` (120 ms) ahead, so only the steps of a stall's last part are
 * dropped: at 300 ms that is about one step of 139 ms, which held a note in
 * only some runs, and 800 ms drops four or five steps in every run.
 */
const STALL = 800;

/**
 * The span, on the wall clock, in which a jump of a page's clock can leave
 * the two pages out. A jump of the host's clock also leaves out every note
 * the client laid before its skew followed it (`followed`, read off its
 * network pair), however late it sounds: a busy machine's late timers can
 * take the telling past `SETTLE`, and a note laid by the old skew sounds by
 * it (#592). A jump of the host's clock that a stall of its main
 * thread begins before the host has told (within `SETTLE` of it) is told to
 * the client only when the host runs again, so it settles from the stall's
 * end, not from where the output pair placed it (`stalled`: the host's
 * stalls; none for the client's jumps).
 */
const unsettled = (
  { at, by }: ClockJump,
  stalled: readonly Stall[] = [],
  followed: number | null = null,
) => {
  const size = Math.abs(by);
  const slewing = size >= TOLD ? 0 : Math.max(0, size - IN_STEP) / SLEWED;
  const told = stalled.find((s) => s.from <= at + SETTLE && s.to >= at)?.to ?? at;
  return { from: at - AHEAD, to: told + SETTLE + slewing, followed, size };
};

/**
 * The host starts the band at full energy, the client joins, and six
 * seconds on, one page's audio is held, as a device whose output drops
 * buffers is. After twelve seconds each note the client sounded is set
 * against the host's nearest of the same voice, on the clock both pages
 * share. Every note must be within `IN_STEP` of the host's but where a
 * jump of either page's clock is still settling: the hold, and any jump a
 * busy machine makes on its own, which the pairings show. There, a note
 * may be out by no more than the jumps settling and `IN_STEP`. And where
 * the client's best round trip is longer than `TRIP`, half of what it is
 * longer is allowed too, as its offset is good to no better. So the
 * check asks the same of every machine, whether its audio drops buffers or
 * not, and a clock that slews a jump it should follow fails it on every
 * machine (T8).
 */
async function inStep(
  page: Page,
  client: Page,
  session: string,
  {
    lobby = '',
    hold,
    holdFor,
    stallHost = false,
  }: { lobby?: string; hold: 'host' | 'client'; holdFor: number; stallHost?: boolean },
) {
  const hostErrors = await listen(page);
  const clientErrors = await listen(client);

  await host(page, session, lobby);
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await join(client, session, 'Ada', lobby);
  await joined(page, 'Ada');
  await expect(state(client)).toContainText('host playing');
  // A client draws no control it can't use: the host starts and stops the band.
  const transport = client.getByRole('region', { name: 'Transport' });
  await expect(transport).toBeVisible();
  await expect(transport.getByRole('button')).toHaveCount(0);

  await client.waitForTimeout(6000);
  const held = hold === 'host' ? page : client;
  const heldAt = await held.evaluate(() => performance.timeOrigin + performance.now());
  await holdAudio(held, holdFor);
  await client.waitForTimeout(3000);
  // The host's page does nothing for a moment, as a busy machine's can.
  if (stallHost)
    await page.evaluate((ms) => {
      const end = performance.now() + ms;
      while (performance.now() < end);
    }, STALL);
  // Six seconds after the hold, so a loaded runner, its host stalling a dozen times, still settles more than 40 notes:
  // three gave 35 and 40 where 69 to 90 is usual (#810).
  await client.waitForTimeout(6000);

  // Each page's notes are read one after the other, and a note is heard
  // only once five pairings after it are sampled, so the last notes of the
  // later read have none yet at the earlier: compare up to where both have.
  const hostedAll = await sounded(page);
  const followedAll = await sounded(client);
  const horizon =
    Math.min(...[hostedAll, followedAll].map((notes) => Math.max(...notes.map((n) => n.heard)))) -
    100;
  const hosted = hostedAll.filter((n) => n.heard <= horizon + 50);
  const followed = followedAll.filter((n) => n.heard <= horizon);
  const hostStalls = await stalls(page);
  const clientStalls = await stalls(client);
  const net = await networkReadings(client);
  /** The client's network pair as it read at `t`: its best round trip bounds its offset to half of it (#509). */
  const netAt = (t: number) => net.findLast((n) => n.wall <= t);
  const trips = net.flatMap((n) => (n.trip === null ? [] : [n.trip]));
  const hostJumps = await clockJumps(page);
  const clientJumps = await clockJumps(client);
  const jumps = [...hostJumps, ...clientJumps];
  // The hold jumped the held page's clock by more than the client's clock
  // can slew. A median moves a sample or two before the jump, and a
  // pairing is read a little after the moment it pairs, so the jump can be
  // found some milliseconds before the hold began.
  const holdJumps = (await clockJumps(held)).filter(
    (s) => s.at >= heldAt - 100 && s.at < heldAt + 500,
  );
  expect(
    holdJumps.some((s) => Math.abs(s.by) >= TOLD),
    `jumps of the held clock: ${(await clockJumps(held)).map((s) => `${s.by.toFixed(1)} ms at ${((s.at - heldAt) / 1000).toFixed(3)} s`).join(', ')}`,
  ).toBe(true);
  /**
   * When, on the wall clock, the client's skew moved by about a jump of the host's clock (half to one and a half of
   * it), within `FOLLOWS` of it: when it was told. Null where it never was: it joined after, or the jump was one its
   * host's output pair slews. A move of another size, or later, is something else, as the client's own hold.
   */
  const followedAt = (j: ClockJump) => {
    const before = netAt(j.at)?.skew ?? null;
    if (before === null) return null;
    const size = Math.abs(j.by);
    const told = net.find((n) => {
      if (n.wall <= j.at || n.wall > j.at + FOLLOWS || n.skew === null) return false;
      const moved = Math.abs(n.skew - before);
      return moved >= size / 2 && moved <= (3 * size) / 2;
    });
    return told?.wall ?? null;
  };
  const followedAfter = (j: ClockJump) => {
    const told = followedAt(j);
    return told === null ? 'never' : `${(told - j.at).toFixed(0)} ms`;
  };
  const spans = [
    ...hostJumps.map((j) => unsettled(j, hostStalls, followedAt(j))),
    ...clientJumps.map((j) => unsettled(j)),
  ];
  /** How far, in milliseconds, the jumps still settling as a note sounds, or whose telling it was laid before, may put it out. */
  const settling = ({ at, laid }: { at: number; laid: number }, over = spans) =>
    over
      .filter((s) => at >= s.from && (at <= s.to || (s.followed !== null && laid <= s.followed)))
      .reduce((sum, s) => sum + s.size, 0);
  /**
   * How far past `TRIP`'s the client's network offset may be out for a note: half its best round trip as the note was
   * laid, by the skew in force then, or as it sounded. Early on, the best trip shrinks fast, and a note laid more than
   * `AHEAD` before it sounds was laid by a reading the moment `AHEAD` before it missed (#592).
   */
  const far = ({ at, laid }: { at: number; laid: number }) =>
    Math.max(0, ...[laid, at - AHEAD, at].map((t) => ((netAt(t)?.trip ?? TRIP) - TRIP) / 2));
  /** How far, in milliseconds, a note may be out: `IN_STEP`, every jump still settling as it sounds, the client's round trip past `TRIP`, and, for one heard late, what its press was short of `LEAD`. */
  const allowed = (g: { at: number; laid: number; gap: number; short: number }) =>
    IN_STEP + settling(g) + far(g) + (g.gap > 0 ? g.short : 0);

  // Each note the client sounded, against the host's nearest of the same voice.
  // (to the hundredth of a hertz: a note pressed over one of its own still sounding is pressed a millionth of a
  // semitone off, `EPSILON` in `src/audio/output.ts`, and whether one still sounds can differ between the pages)
  const voice = (h: Heard) => `${h.kind} ${h.frequency?.toFixed(2)}`;
  const gaps = followed.map((f) => {
    const gap = hosted
      .filter((h) => voice(h) === voice(f))
      .reduce(
        (best, h) => (Math.abs(f.heard - h.heard) < Math.abs(best) ? f.heard - h.heard : best),
        Infinity,
      );
    // How far short of `LEAD` the client pressed it, in milliseconds: its page came to it late, as one busy starting to
    // play does, and it is heard late by up to that (#854). `steady` below asks that most are pressed in time.
    const short = f.ahead === null ? 0 : Math.max(0, LEAD - f.ahead) * 1000;
    return { at: f.heard, laid: f.laid, gap, short, ahead: f.ahead, voice: voice(f) };
  });
  // A note the client sounded and the host didn't is one the host's
  // transport dropped, where its page stalled past it (T1): from the stall
  // on, until a tick came back and an output's latency more. Every other
  // note has the host's, within what is allowed as it sounds: `IN_STEP`,
  // the size of every jump still settling there, however large (a busy
  // machine's output can drop more than 50 ms at once), and the client's
  // round trip past `TRIP`.
  const dropped = (t: number) => hostStalls.some((s) => t >= s.from && t <= s.to + 100);
  // One the host pressed late there sounds late on it by up to its ring and a block (`LEAD_FRAMES` in
  // `src/audio/output.ts`, 58 ms): cells' player lays a key pressed after its time in the next window it lays.
  const judged = gaps.filter(
    (g) => !((Math.abs(g.gap) >= 50 || g.gap < -IN_STEP) && dropped(g.at)),
  );
  const out = judged.filter((g) => !(Math.abs(g.gap) <= allowed(g)));
  const wide = judged.filter((g) => Math.abs(g.gap) >= 50);
  // The notes a hold of the host's could put out: laid by the old skew, before the client followed the hold's jump,
  // and sounding after the hold. The band may rest there (a sparse first section), and then there are none.
  const holdJump = hold === 'host' ? holdJumps.find((j) => Math.abs(j.by) >= TOLD) : undefined;
  const holdTold = holdJump ? followedAt(holdJump) : null;
  const reached = judged.filter((g) => holdTold !== null && g.at >= heldAt && g.laid <= holdTold);
  // Settled: pressed in time, with no jump an output pair tells (`TOLD`) settling. A smaller one, which a busy
  // machine's clock makes and takes back several times a second, is within `IN_STEP` anyway: counted as settling, those
  // left 12 to 40 notes of 138 to 230 (#810).
  const told = spans.filter((s) => s.size >= TOLD);
  const steady = judged.filter((g) => g.short === 0 && settling(g, told) === 0);
  // (less what the client's round trip lets each be out by, as `allowed`: on a busy machine it is 3 to 9 ms, not `TRIP`)
  const sorted = steady.map((g) => Math.max(0, Math.abs(g.gap) - far(g))).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const since = (t: number) => ((t - heldAt) / 1000).toFixed(2);
  // Jumps too small for the 1 ms the check reads (an output pair slews those), read only to say what a failure was near.
  const fine = [
    ...(await clockJumps(page, 0.3)).map((j) => ({ ...j, page: 'host' })),
    ...(await clockJumps(client, 0.3)).map((j) => ({ ...j, page: 'client' })),
  ];
  const summary =
    `${lobby || 'tabs'}, the ${hold} held: ${followed.length} notes, ` +
    `${gaps.length - judged.length} dropped in the host's ${hostStalls.length} stalls, ` +
    `${wide.length} out by 50 ms or more in a jump${hold === 'host' ? `, ${reached.length} of them the hold could reach` : ''}; ` +
    `${steady.length} settled: median ${median.toFixed(2)} ms, worst ${sorted.at(-1)!.toFixed(2)} ms; ` +
    `clocks jumped ${jumps.map((s) => `${s.by.toFixed(1)} ms at ${since(s.at)} s`).join(', ')} from the hold; ` +
    `out past what is allowed: ${out.map((g) => `${g.voice} ${g.gap.toFixed(1)} at ${since(g.at)} s, past ${allowed(g).toFixed(1)}, the client's best round trip ${netAt(g.at)?.trip?.toFixed(1)} ms, pressed ${g.ahead === null ? 'by no press the probe knows' : `${(g.ahead * 1000).toFixed(0)} ms ahead, ${g.short.toFixed(1)} ms short`}, laid ${(g.at - g.laid).toFixed(0)} ms before it sounded, the trip then ${netAt(g.laid)?.trip?.toFixed(1)} ms`).join('; ') || 'none'}; ` +
    `jumps over 0.3 ms within a second of a note out: ${
      fine
        .filter((j) => out.some((g) => Math.abs(j.at - g.at) <= 1000))
        .map((j) => `${j.page} ${j.by.toFixed(2)} ms at ${since(j.at)} s`)
        .join(', ') || 'none'
    }; ` +
    `the client's skew followed the host's jumps ${hostJumps.map((j) => `${j.by.toFixed(1)} ms at ${since(j.at)} s after ${followedAfter(j)}`).join(', ') || 'none'}; ` +
    `the client's best round trip ${trips.length ? `${Math.min(...trips).toFixed(1)} to ${Math.max(...trips).toFixed(1)} ms` : 'unread'}; ` +
    `the host's stalls ${hostStalls.map((s) => `${since(s.from)} to ${since(s.to)} s`).join(', ')}; ` +
    `the client's within a second of a note out ${
      clientStalls
        .filter((s) => out.some((g) => s.from <= g.at + 1000 && s.to >= g.at - 1000))
        .map((s) => `${since(s.from)} to ${since(s.to)} s`)
        .join(', ') || 'none'
    }`;
  console.log(summary);
  // Each fault met its path: the stall dropped host notes the client
  // played, and the wide hold put notes 50 ms or more out, where the band played any it could reach.
  if (stallHost) expect(gaps.length - judged.length).toBeGreaterThan(0);
  if (holdFor === HOLDS.wide && reached.length > 0)
    expect(reached.filter((g) => Math.abs(g.gap) >= 50).length, summary).toBeGreaterThan(0);
  expect(steady.length).toBeGreaterThan(40);
  expect(median).toBeLessThan(1);
  // A failure carries the whole run, its jumps and stalls, so it can be read without a rerun (#342).
  expect(
    out.map((g) => `${since(g.at)} s: ${g.gap.toFixed(1)} ms, past ${allowed(g).toFixed(1)}`),
    summary,
  ).toEqual([]);

  await end(client, 'Leave session', 'Yes, leave');
  await expect(client.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
  await expect(state(page)).toContainText('nobody has joined');
  expect(hostErrors).toEqual([]);
  expect(clientErrors).toEqual([]);
}

test("a client joins a session and sounds with its host, note for note, through a hold of the host's audio past 50 ms", async ({
  page,
  context,
}) => {
  await inStep(page, await context.newPage(), 'e2e jam', { hold: 'host', holdFor: HOLDS.wide });
});

/**
 * How many bars both pages must have played whole for the comparison to count:
 * eight, from the bar after the first either played an event in (bars 1 or 2
 * on), the first section's, which holds the first text and is laid as the
 * second, ahead, arrives. The check waits for them by
 * the bars played, not for a time, as how far a fixed wait reaches depends on
 * when the song starts (20 s reached bar 6 to 8 over six runs).
 */
const BARS_COMPARED = 8;

/** The last bar a page's outputs played an event in, or -1 before any. */
const lastBar = (page: Page) =>
  page.evaluate(() => Math.max(-1, ...window.jambot!.played().events.map((e) => e.bar)));

/** The first and last bars a page's outputs played an event in, or null before any. */
const barsPlayed = (page: Page) =>
  page.evaluate(() => {
    const bars = window.jambot!.played().events.map((e) => e.bar);
    return bars.length ? { first: Math.min(...bars), last: Math.max(...bars) } : null;
  });

/**
 * Waits until both pages have played `BARS_COMPARED` bars whole, as `compareSession` counts them: from the bar after
 * the later of their first bars to the bar before the earlier of their last. Which bar a page plays its first event in
 * is the song's: where it is 1, a wait to bar 9 compares only bars 2 to 8 (nightly, 2026-12-21), so the wait counts
 * from the bars the pages started in, not to a fixed bar.
 */
async function bothPlayedWhole(page: Page, client: Page) {
  await expect
    .poll(
      async () => {
        const [mine, theirs] = await Promise.all([barsPlayed(page), barsPlayed(client)]);
        if (!mine || !theirs) return 0;
        return Math.min(mine.last, theirs.last) - Math.max(mine.first, theirs.first) - 1;
      },
      { timeout: 40_000, intervals: [500] },
    )
    .toBeGreaterThanOrEqual(BARS_COMPARED);
}

test('a client plays what its host plays, event for event: part, note, velocity, onset and length, through cells, the section texts on the wire (#446, #469), and what a stall of its page drops is dropped late (#462)', async ({
  page,
  context,
}) => {
  const client = await context.newPage();
  const hostErrors = await listen(page);
  const clientErrors = await listen(client);
  await host(page, 'cells jam');
  await join(client, 'cells jam', 'Ada');
  await joined(page, 'Ada');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await expect(state(client)).toContainText('host playing');
  // The client's page does nothing for a moment in bar 3, as a busy machine's can: what its clock
  // passed it drops late, and the bound asks that every event it lacks is one of those (#462).
  await expect
    .poll(() => lastBar(client), { timeout: 30_000, intervals: [100] })
    .toBeGreaterThanOrEqual(3);
  await client.evaluate((ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end);
  }, STALL);
  await bothPlayedWhole(page, client);

  const compared = await sessionAgrees(page, client);
  const [mine, theirs] = await Promise.all(
    [page, client].map((p) => p.evaluate(() => window.jambot!.shadow)),
  );
  console.log(
    `bars ${compared.bars.from} to ${compared.bars.to}: ${compared.events} events, ` +
      `the client lacked ${compared.lacked.client.events} and dropped ${compared.lateEvents.client} late, ` +
      `the host lacked ${compared.lacked.host.events} and dropped ${compared.lateEvents.host} late; ` +
      `onsets apart by ${(compared.largest.onset * 1000).toFixed(3)} ms at most; ` +
      `the host told ${mine!.texts.told} texts of ${mine!.wire.p50} to ${mine!.wire.max} bytes, ` +
      `the client was given ${theirs!.texts.given}, played ${theirs!.played.cells} from cells and ${theirs!.played.band} from the band, ` +
      `the least time before play ${theirs!.arrival.least.given} s, ${theirs!.arrival.late} late`,
  );
  // Every event of the bars both played whole, whatever the song composed in them: at least `BARS_COMPARED`.
  expect(compared.bars.to - compared.bars.from + 1).toBeGreaterThanOrEqual(BARS_COMPARED);
  expect(compared.events).toBeGreaterThan(0);
  // The stall dropped some of the client's events late, each of them accounted for (`sessionAgrees`).
  expect(compared.lateEvents.client).toBeGreaterThan(0);
  expect(compared.lacked.client.events).toBeGreaterThan(0);
  await playsThroughCells(page);
  expect(mine!.texts.told).toBeGreaterThanOrEqual(2);
  expect(theirs!.from).toBe('scored');
  expect(theirs!.texts.given).toBe(mine!.texts.told);
  expect(theirs!.arrival.late).toBe(0);
  await playsThroughCells(client);
  expect(hostErrors).toEqual([]);
  expect(clientErrors).toEqual([]);
});

test('a client of session version 2 plays its host’s scores on the clock its conducts give, event for event, and none of the band’s own notes, and its host counts no bar it lacked (#553)', async ({
  page,
  context,
}) => {
  const client = await context.newPage();
  const hostErrors = await listen(page);
  const clientErrors = await listen(client);
  await host(page, 'score jam');
  await join(client, 'score jam', 'Ada');
  await joined(page, 'Ada');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await expect(state(client)).toContainText('host playing');
  await bothPlayedWhole(page, client);
  const compared = await sessionAgrees(page, client);
  const theirs = (await client.evaluate(() => window.jambot!.shadow))!;
  console.log(
    `version 2: bars ${compared.bars.from} to ${compared.bars.to}: ${compared.events} events, ` +
      `the client lacked ${compared.lacked.client.events}, was given ${theirs.texts.given} scores, ` +
      `played ${theirs.played.cells} from cells and ${theirs.played.band} from the band`,
  );
  expect(compared.bars.to - compared.bars.from + 1).toBeGreaterThanOrEqual(BARS_COMPARED);
  expect(compared.events).toBeGreaterThan(0);
  expect(compared.lacked.client.events).toBe(0);
  expect(theirs.from).toBe('scored');
  expect(theirs.texts.given).toBeGreaterThanOrEqual(2);
  // The bars its client told it it lacked (`lacked`), as the host counts them: none.
  expect(await page.evaluate(() => window.jambot!.lacked)).toEqual({
    silent: 0,
    digest: 0,
    lock: 0,
    late: 0,
    bars: 0,
  });
  await playsThroughCells(page);
  await playsThroughCells(client);
  expect(hostErrors).toEqual([]);
  expect(clientErrors).toEqual([]);
});

test("a client in another browser context joins through the lobby server, in step through a hold of the client's audio and a stall of the host's page", async ({
  page,
  browser,
}) => {
  // Contexts share no BroadcastChannel: only the server connects them.
  const elsewhere = await browser.newContext();
  // The lobby server keeps a session's name a while after its host's page goes, so each repeat hosts its own.
  await inStep(page, await elsewhere.newPage(), `server jam ${test.info().repeatEachIndex}`, {
    lobby: LOBBY,
    hold: 'client',
    holdFor: HOLDS.some,
    stallHost: true,
  });
  await elsewhere.close();
});

test('a host that admits by a code turns away a join with another, saying why, seats one without it to listen and lets it play at its word, and a player with its code plays what the host plays, event for event, through the lobby server (#461)', async ({
  page,
  browser,
}) => {
  const elsewhere = await browser.newContext();
  const client = await elsewhere.newPage();
  const hostErrors = await listen(page);
  const clientErrors = await listen(client);
  await host(page, 'code jam', LOBBY);
  const code = await admitByCode(page);
  expect(code).toMatch(/^\d{6}$/);
  await expect(page.getByText(/anyone without it listens/)).toBeVisible();

  await useLobby(client, LOBBY);
  await useName(client, 'Ada');
  const other = code.replace(/\d$/, (d) => String((Number(d) + 1) % 10));
  await ask(client, 'code jam', other);
  await expect(client.getByRole('status')).toHaveText(
    "That is not this session's code: ask the host for it.",
  );
  await expect(client.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
  await expect(state(page)).toContainText('Hosting · nobody has joined');

  // Without the code, a client listens, and is told so.
  await ask(client, 'code jam', '');
  await expect(state(client)).toContainText('Following');
  await openSession(client);
  await expect(client.getByText(/without it you listen/)).toBeVisible();
  await expect(client.getByText('Listening as')).toBeVisible();
  await joined(page, 'Ada');
  // The host lets her play, and she is told at once (#567).
  await page.getByRole('button', { name: 'Let Ada play' }).click();
  await expect(client.getByText('Playing as')).toBeVisible({ timeout: 2000 });
  await expect(client.getByText(/without it you listen/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Make Ada listen' })).toBeVisible();
  // A player nudges, where a listener had nothing to press (step 2).
  await openStyle(client);
  await client.getByRole('button', { name: 'Energy up' }).click();
  await expect(client.locator('p.nudged')).toContainText('You nudged energy up');
  // The host's log says it, and the joins before it (step 3).
  await openSession(page);
  const log = page.getByRole('list', { name: 'Session log' });
  await expect(log).toContainText('Ada nudged energy up.');
  await expect(log).toContainText('Ada joined, to listen.');
  await end(client, 'Leave session', 'Yes, leave');
  await expect(state(page)).toContainText('Hosting · nobody has joined');

  await ask(client, 'code jam', code);
  await expect(state(client)).toContainText('Following');
  await joined(page, 'Ada');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await expect(state(client)).toContainText('host playing');
  await bothPlayedWhole(page, client);
  const compared = await sessionAgrees(page, client);
  console.log(
    `by code: bars ${compared.bars.from} to ${compared.bars.to}, ${compared.events} events, ` +
      `the client lacked ${compared.lacked.client.events}, onsets apart by ${(compared.largest.onset * 1000).toFixed(3)} ms at most`,
  );
  expect(compared.bars.to - compared.bars.from + 1).toBeGreaterThanOrEqual(BARS_COMPARED);
  expect(compared.events).toBeGreaterThan(0);
  expect(hostErrors).toEqual([]);
  expect(clientErrors).toEqual([]);
  await elsewhere.close();
});

test('the door lists the sessions open with their players, local and global apart, and drops a client back to it when its host closes', async ({
  page,
  browser,
}) => {
  await listen(page);
  await host(page, 'Listed Jam', LOBBY);
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await listen(other);
  await useLobby(other, LOBBY);
  const found = listed(other, 'Listed Jam');
  await expect(found).toHaveAttribute('title', /lobby server/i);
  await expect(found).toHaveText(/1$/);
  await useName(other, 'Bob');
  await found.click();
  await expect(state(other)).toContainText('Following');
  await joined(page, 'Bob');

  // A session between the tabs of a browser is listed as local, and the global one is not listed
  // where no lobby server was given. Its own context: what a page keeps to come back is shared.
  const tabs = await browser.newContext();
  const tab = await tabs.newPage();
  const third = await tabs.newPage();
  await listen(tab);
  await listen(third);
  await host(tab, 'Tab Jam');
  await expect(listed(third, 'Tab Jam')).toHaveAttribute('title', /in this browser/i, {
    timeout: 8000,
  });
  await expect(listed(third, 'Listed Jam')).toHaveCount(0);
  await tabs.close();

  // The host closes: its client is back at the door, and told why.
  await end(page, 'Close session', 'Yes, close it');
  await expect(other.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
  await expect(other.getByRole('status')).toHaveText('The host closed the session.');
  await elsewhere.close();
});

/**
 * The loudest sample at the speakers, every 10 ms for `ms` milliseconds,
 * with the time it was read, and the page clock's time the record began at.
 */
const record = (page: Page, ms: number) =>
  page.evaluate(
    (ms) =>
      new Promise<{ began: number; samples: { t: number; level: number }[] }>((resolve) => {
        const monitor = (window as unknown as { monitor: AnalyserNode }).monitor;
        const data = new Float32Array(monitor.fftSize);
        const out: { t: number; level: number }[] = [];
        const began = performance.now();
        const id = setInterval(() => {
          monitor.getFloatTimeDomainData(data);
          const t = performance.now() - began;
          out.push({ t, level: Math.max(...data.map(Math.abs)) });
          if (t > ms) {
            clearInterval(id);
            resolve({ began, samples: out });
          }
        }, 10);
      }),
    ms,
  );

test('a session joined comes in on a fade, not at full volume, and leaving fades it out', async ({
  page,
  context,
}) => {
  await listen(page);
  const client = await context.newPage();
  await listen(client);
  await host(page, 'fade jam');
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('100');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await useName(client, 'Ada');
  await listed(client, 'fade jam').click({ timeout: 8000 });
  const { began, samples: trace } = await record(client, 9000);

  // The master is set to silence at the join and, once the band plays,
  // rises on a time constant: nothing is heard before the rise begins, and
  // the band is audible once it is up. What the page asks of the master is
  // read, not the first 150 ms of sound after the rise: the first note comes
  // 350 to 500 ms after it, at whatever part of the rise a note happens to
  // land.
  const master = await masterCalls(client);
  const muted = master.find((c) => c.kind === 'set' && c.value === 0);
  const rise = master.find((c) => c.kind === 'target' && c.value > 0 && c.timeConstant >= 0.3);
  expect(muted, 'the master is set to silence at the join').toBeDefined();
  expect(rise, 'the master then rises on a time constant').toBeDefined();
  expect(muted!.at).toBeLessThan(rise!.at);
  const levels = (from: number, to: number) =>
    trace.filter((s) => s.t >= from && s.t < to).map((s) => s.level);
  expect(Math.max(...levels(0, rise!.at - began))).toBeLessThan(0.001);
  expect(Math.max(...levels(rise!.at - began + 3000, rise!.at - began + 6000))).toBeGreaterThan(
    0.1,
  );

  // Leaving fades the band out: it plays on while it does, and the door comes once it is quiet.
  const leaving = record(client, 2500);
  const clicked = Date.now();
  await end(client, 'Leave session', 'Yes, leave');
  await expect(client.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
  expect(Date.now() - clicked).toBeGreaterThanOrEqual(400);
  // Counted from the fade the page asked of the master, not from the click, whose way through the dialog takes its own
  // time: half a second of fade, then nothing that still rings is raised again, since the master waits for the next
  // play (#842).
  const { began: from, samples: after } = await leaving;
  const asked = await masterCalls(client);
  const fall = asked.findLast((c) => c.kind === 'target' && c.value === 0);
  expect(fall, 'the master falls on a time constant').toBeDefined();
  expect(asked.filter((c) => c.at > fall!.at)).toEqual([]);
  const quiet = after.filter((s) => s.t > fall!.at - from + 1000).map((s) => s.level);
  expect(quiet.length).toBeGreaterThan(20);
  expect(Math.max(...quiet)).toBeLessThan(0.0005);
});

test('one tap does not end a session: closing or leaving asks first', async ({ page, context }) => {
  await listen(page);
  const client = await context.newPage();
  await listen(client);
  await host(page, 'careful jam');
  await join(client, 'careful jam', 'Ada');
  await joined(page, 'Ada');

  await openSession(page);
  await page.getByRole('button', { name: 'Close session' }).click();
  await expect(page.getByRole('alertdialog')).toHaveText(
    /Close careful jam for everyone\? 1 other is playing in it\./,
  );
  await page.getByRole('button', { name: 'Keep playing' }).click();
  await expect(state(page)).toContainText('Hosting');

  await openSession(client);
  await client.getByRole('button', { name: 'Leave session' }).click();
  await client.getByRole('button', { name: 'Stay' }).click();
  await expect(state(client)).toContainText('Following');
  await joined(page, 'Ada');
});

test("a client's motif reaches the host's Muse, and both lead lines, named by its player", async ({
  page,
  context,
}) => {
  await listen(page);
  const client = await context.newPage();
  await listen(client);
  await host(page, 'motif jam');
  // At energy 0 the repository's meter nearest Synth-pop is 6/8: 4/4 asked for keeps the steps below (#375).
  await askForMeter(page, '4/4');
  await openStyle(page);
  await page.getByRole('slider', { name: /Energy/ }).fill('0');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await join(client, 'motif jam', 'Ada');
  await expect(state(client)).toContainText('host playing');
  await expect(transport(client).getByText('Intro 3/8')).toBeVisible({ timeout: 8000 });

  // Synth-pop at 108 bpm: three notes four steps apart, in one bar.
  const step = 15 / 108;
  const typed = async () => {
    await client.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    for (const key of ['a', 'd', 'g']) {
      await client.keyboard.down(key);
      await client.waitForTimeout(60);
      await client.keyboard.up(key);
      await client.waitForTimeout(step * 4 * 1000 - 60);
    }
  };
  await openCard(page, 'Muse');
  await openCard(client, 'Muse');
  // A bar's notes are one motif, and the three take half a bar and more: where a busy machine types them across a bar
  // line, or the ear is told too late, the Muse has another, so they are typed again, up to three times.
  const took = page.getByText(/: Took a 3-note motif from Ada's computer keys\./).first();
  const bar = async () => /\d+\/\d+/.exec((await transport(client).textContent()) ?? '')?.[0];
  for (let times = 1; times <= 3; times++) {
    if (times > 1) {
      const was = await bar();
      await expect.poll(bar, { timeout: 8000, intervals: [50] }).not.toBe(was);
    }
    await typed();
    const heard = await took.waitFor({ timeout: 6000 }).then(
      () => true,
      () => false,
    );
    if (heard) break;
  }
  await expect(took).toBeVisible();
  // The client shows the host's Muse too.
  await expect(
    client.getByText(/: Took a 3-note motif from Ada's computer keys\./).first(),
  ).toBeVisible();
  // And both show the lead playing it, named by its player: the bars carry it, not a message of its own (#164).
  const playing = /Lead is playing the motif from Ada's computer keys, heard in bar \d+\./;
  for (const screen of [page, client])
    await expect(screen.locator('details[aria-label="Band"] summary .sub')).toContainText(playing, {
      timeout: 8000,
    });
});

test("a client's drums reach the host's Muse, which files the groove under its player's name (#410)", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await listen(page);
  const client = await context.newPage();
  await listen(client);
  await host(page, 'drum jam');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await join(client, 'drum jam', 'Ada');
  await expect(state(client)).toContainText('host playing');

  // Ada's own pattern on the Rhythm view, on steps every meter's bar has, played with the band.
  await showView(client, 'Rhythm');
  await client.getByRole('radio', { name: 'Edit' }).click();
  // (the grid is one application: its cursor from Kick, step 1, by the arrows, Enter putting a hit in)
  const grid = client.locator('.rhythm [role="application"]');
  await grid.focus();
  const keys = [
    'Enter',
    'ArrowDown',
    'ArrowDown',
    'ArrowDown',
    'ArrowRight',
    'ArrowRight',
    'Enter',
  ];
  keys.push('ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'Enter');
  keys.push('ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'Enter');
  for (const key of keys) await grid.press(key);
  await expect(grid).toHaveAttribute('aria-label', /^Closed hat, step 7: mine/);
  await client.getByRole('button', { name: '▶ Mine' }).click();

  // The host's Muse files it where the next section is planned: within two sections at Synth-pop's tempo.
  await showView(page, 'Cells');
  // (the Cells view opens on what plays, #642: what the band filed is the Library's)
  await page.getByRole('radio', { name: 'Library' }).click();
  await page.getByRole('radio', { name: 'Filed' }).click();
  await expect(page.getByRole('table', { name: 'Fragments' })).toContainText('Ada', {
    timeout: 45_000,
  });
});

test('a second host cannot take a session name that is open', async ({ page, context }) => {
  await listen(page);
  const other = await context.newPage();
  await listen(other);
  await host(page, 'taken');
  await other.getByRole('textbox', { name: 'Session name' }).fill('Taken ');
  await other.getByRole('button', { name: 'Host', exact: true }).click();
  await expect(other.getByText('A session named “Taken” is already open.')).toBeVisible();
});

test('a host page that reloads keeps its session and its client, and a client page that reloads joins again as itself', async ({
  page,
  browser,
}) => {
  const elsewhere = await browser.newContext();
  const client = await elsewhere.newPage();
  await listen(page);
  await listen(client);
  await host(page, 'reload jam', LOBBY);
  await page.getByRole('button', { name: 'Start the band' }).click();
  await join(client, 'reload jam', 'Ada', LOBBY);
  await expect(state(client)).toContainText('host playing');
  await joined(page, 'Ada');

  // While the host's page is gone, the door lists its session as away, within
  // the lobby's next answer, and offers no join to it, until the page is back (#496).
  const doorContext = await browser.newContext();
  const door = await doorContext.newPage();
  await listen(door);
  await useLobby(door, LOBBY);
  const atDoor = listed(door, 'reload jam');
  await expect(atDoor).toBeEnabled({ timeout: 8000 });
  await expect(atDoor).not.toContainText('away');
  const app = page.url();
  await page.goto('about:blank');
  await expect(atDoor).toContainText('away');
  await expect(atDoor).toBeDisabled();
  await page.goto(app);
  await expect(state(page)).toContainText('Hosting');
  await expect(atDoor).not.toContainText('away');
  await expect(atDoor).toBeEnabled();
  await doorContext.close();

  // The host's page goes and comes back: the lobby holds the session, the page
  // reopens it from what it kept, and the client, never disconnected, joins again.
  await page.reload();
  await expect(state(page)).toContainText('Hosting');
  await joined(page, 'Ada');
  await expect(state(client)).toContainText('Following');
  await expect(state(client)).toContainText('host stopped');
  await page.getByRole('button', { name: 'Start the band' }).click();
  await expect(state(client)).toContainText('host playing');

  // The client's page goes and comes back: it joins as the player it was, and
  // the host still lists one Ada, not two.
  await client.reload();
  await expect(state(client)).toContainText('Following');
  await expect(state(client)).toContainText('host playing');
  await joined(page, 'Ada');

  // Leaving on purpose leaves nothing to come back to: the client's reload lands on the door.
  await end(client, 'Leave session', 'Yes, leave');
  await client.reload();
  await expect(client.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
  await expect(sessionCard(client)).toHaveCount(0);

  // Nor does closing.
  await end(page, 'Close session', 'Yes, close it');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Solo', exact: true })).toBeVisible();
  await expect(sessionCard(page)).toHaveCount(0);
  await elsewhere.close();
});
