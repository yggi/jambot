import {
  INITIAL_STYLE,
  type Judgement,
  LOOKAHEAD,
  METER_REPOSITORY,
  type MuseOutput,
  NUDGED,
  RHYTHM_REPOSITORY,
  SECTION_TYPES,
  type Style,
  type Remembered,
  type SongClock,
  type TransportEnv,
  clockOfTransport,
  holding,
  judgeBar,
  transport,
} from '@jambot/engine';
import { describe, expect, it } from 'vitest';
import hub from '../fixtures/contracts/session.json';
import { EAR, earListen } from './ear.ts';
import { type SentBar, sentBars } from './host.ts';
import { conductOf } from './host-v2.ts';
import {
  type BarConduct,
  type ClientMessage,
  FIRST_PROTOCOL,
  LACKED_WHYS,
  NO_LACKED,
  PLAYED_MOST,
  CODE_DIGITS,
  CODE_LISTENS,
  CODE_LOCKED,
  CODE_WRONG,
  WRONG_CODES,
  wrongCodesWithin,
  PROTOCOL,
  ROLES,
  BAND_VOICES,
  type SectionScore,
  codeOf,
  countLacked,
  dropsFrom,
  isChannelVoice,
  heardFrom,
  lackedIn,
  playerOf,
  playerSource,
  readClientMessage,
  readHostMessage,
  refusal,
  sameMajor,
  sourceName,
} from './protocol.ts';

/** Every path to a plain value in a value, with the value's type: its shape. */
function paths(value: unknown, at = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => paths(v, `${at}[]`));
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([k, v]) => paths(v, at ? `${at}.${k}` : k));
  return [`${at}: ${value === null ? 'null' : typeof value}`];
}
const shapeOf = (values: readonly unknown[]) =>
  [...new Set(values.flatMap((v) => paths(v)))].sort();

/**
 * The bars a host composes over 75 seconds of full energy and harmony, with a
 * motif heard in bar 2 so that bars carry an offer and accents, and the
 * judgements of the notes heard. The repository gives that style 10/8, whose
 * bars are 20 steps, so 75 seconds hold the bars a minute of 4/4 does, enough
 * for the Muse to forget a motif.
 */
function travelling(style: Style = { ...INITIAL_STYLE, energy: 1, harm: 1 }): {
  bars: SentBar[];
  judgements: Judgement[];
  log: MuseOutput[];
  memory: Remembered[];
} {
  const env: TransportEnv = {
    seed: 3,
    start: 0,
    track: holding(style),
    wish: { tonic: null, mode: 'aeolian', melodic: null },
    // No meter asked for: each section's plan says the repository's meter and its share (#375),
    // and the rhythm the composer finds that fits it, with its clave where one layers (#397).
    repository: METER_REPOSITORY,
    rhythms: RHYTHM_REPOSITORY,
  };
  // The motif in bar 2, and again in bar 3, so the log carries a recognition: each
  // bar where the song's clock starts it, in whatever meter the repository gives.
  const inBar = (bar: number, clock: SongClock) =>
    [69, 72, 76, 74].map((note, i) => ({
      note,
      velocity: 110 - i * 20,
      source: 'a client',
      position: clock.barStart(bar) + i * 4,
      end: i === 3 ? null : clock.barStart(bar) + 1 + i * 4,
    }));
  const heard = [2, 3];
  let carried = transport.initial;
  const bars: SentBar[] = [];
  const log: MuseOutput[] = [];
  let memory: Remembered[] = [];
  for (let t = 0; t < 75; t += 0.025) {
    const clock = clockOfTransport(carried);
    const due =
      carried && heard.length > 0 && carried.head.step > clock.barStart(5 - heard.length) + 2
        ? inBar(heard.shift()!, clock)
        : [];
    const next = transport.advance(env, carried, { now: t, until: t + LOOKAHEAD, heard: due });
    carried = next.carried;
    bars.push(
      ...sentBars(
        next.output.composed,
        next.output.steps,
        carried!.head,
        env.track,
        clockOfTransport(carried),
      ),
    );
    log.push(...next.output.judged);
    // What she remembers while she does: it fades out of the run's end.
    const now = carried?.listening.muse.memory ?? [];
    if (now.length > 0) memory = [...now];
  }
  const notes = [69, 72, 76, 74].map((note, i) => ({
    note,
    velocity: 110 - i * 20,
    source: 'a client',
    position: i * 4,
    end: 1 + i * 4,
  }));
  const judgements = [
    ...judgeBar(notes, 0, { tonic: 9, mode: 'aeolian' }),
    ...judgeBar(notes.slice(0, 2), 0, { tonic: 9, mode: 'aeolian' }),
  ];
  return { bars, judgements, log, memory };
}

/**
 * What a client's ear passes on of a bar of drums (#410): kick, snare and
 * hats struck on the pads, a hat held from a MIDI port, each a little off
 * the grid, as a hand plays.
 */
function playedBars(): (ClientMessage & { kind: 'played' })[] {
  const drums = [36, 42, 38, 42].map((note, i) => ({
    note,
    velocity: 100 - i * 9,
    source: i === 3 ? 'a MIDI port' : 'the drum pads',
    position: 16 + i * 4 + 0.23,
    end: i === 3 ? 16 + i * 4 + 1.71 : null,
  }));
  return earListen(EAR, [], 3 * 16, () => undefined, undefined, drums).played.map((p) => ({
    kind: 'played',
    ...p,
  }));
}

/** A bar's conduct, a section's score, and a song and a welcome that carry them, as a host sends them. */
const conduct: BarConduct = {
  bar: 4,
  start: 12.5,
  seed: 3,
  entropy: 0.3,
  offer: null,
  foreseen: 'd4',
};
const score: SectionScore = {
  bar: 4,
  step: 64,
  section: 'groove',
  text: '* from band',
  unstated: null,
  lock: [{ id: 'styles', hash: 'h1' }],
  fragments: [],
  energy: [0.5, 0.6],
  foreseen: ['d4', 'd5'],
  cut: [],
};
const welcome = {
  kind: 'welcome',
  protocol: PROTOCOL,
  session: 'jam',
  resume: 'token',
  song: {
    seed: 3,
    start: 2,
    track: {},
    swing: {},
    tempoMeter: {},
    conducts: [conduct],
    scores: [score],
  },
  forecast: { from: 4, count: 0, changed: [] },
  muse: {
    offer: null,
    memory: [],
    asOf: null,
    lastPlayed: null,
    log: [],
    dropped: [],
    players: {},
  },
  fragments: [{ id: 'funk_drums~2', hash: 'h2', text: '&drums: x . x .' }],
  band: { id: 'band', hash: 'h3' },
};

describe('the session protocol', () => {
  it("reads each side's messages, and nothing else", () => {
    expect(readHostMessage({ kind: 'stop' })).toEqual({ kind: 'stop' });
    expect(readHostMessage({ kind: 'finale', bar: 9 })).toEqual({ kind: 'finale', bar: 9 });
    expect(readClientMessage({ kind: 'score', ...score })).toBeNull();
    expect(readClientMessage({ kind: 'ping', sent: 1 })).toEqual({ kind: 'ping', sent: 1 });
    for (const junk of [null, 3, 'stop', {}, { kind: 7 }, { kind: 'play' }]) {
      expect(readHostMessage(junk)).toBeNull();
      expect(readClientMessage(junk)).toBeNull();
    }
    // A lobby says a link dropped or a host came back; no peer can say it for it.
    for (const kind of ['lost', 'away', 'back']) {
      expect(readClientMessage({ kind })).toBeNull();
      expect(readHostMessage({ kind })).toBeNull();
    }
    // Each side reads only the other's.
    expect(readHostMessage({ kind: 'ping', sent: 1 })).toBeNull();
    expect(readClientMessage({ kind: 'stop' })).toBeNull();
  });

  it("reads a host's score, conduct and welcome, and a bar or a section, which no host sends, not", () => {
    for (const message of [
      welcome,
      { ...welcome, song: null },
      { kind: 'conduct', ...conduct },
      { kind: 'conduct', ...conduct, start: null, offer: {} },
      { kind: 'score', ...score },
      { kind: 'score', ...score, text: '', unstated: 'the key moves' },
    ])
      expect(readHostMessage(message), JSON.stringify(message)).toBe(message);
    expect(
      readHostMessage({ ...welcome, song: { ...welcome.song, conducts: undefined } }),
    ).toBeNull();
    expect(readHostMessage({ kind: 'bar', sent: { bar: {}, start: 1 } })).toBeNull();
    expect(readHostMessage({ kind: 'section', bar: 0 })).toBeNull();
  });

  it('reads a score of each section type, and refuses one that locks the band, which never travels', () => {
    for (const section of SECTION_TYPES)
      expect(readHostMessage({ kind: 'score', ...score, section }), section).not.toBeNull();
    expect(readHostMessage({ kind: 'score', ...score, section: 'coda' })).toBeNull();
    expect(
      readHostMessage({ kind: 'score', ...score, lock: [{ id: 'band', hash: 'h3' }] }),
    ).toBeNull();
    expect(readHostMessage({ ...welcome, band: null })).not.toBeNull();
  });

  it('reads a conduct whose entropy is from 0 to 1, its ends among them, and none outside', () => {
    for (const entropy of [0, 0.5, 1])
      expect(
        readHostMessage({ kind: 'conduct', ...conduct, entropy }),
        String(entropy),
      ).not.toBeNull();
    for (const entropy of [-0.01, 1.01, Number.NaN, Infinity])
      expect(readHostMessage({ kind: 'conduct', ...conduct, entropy }), String(entropy)).toBeNull();
  });

  it("reads a client's `lacked` of every why, and none with a why the contract doesn't name, a bar not whole or no text (minor 2)", () => {
    for (const why of LACKED_WHYS) {
      const lacked = { kind: 'lacked', bar: 12, why, text: `bar 12: ${why}` };
      expect(readClientMessage(lacked), why).toBe(lacked);
    }
    const lacked = { kind: 'lacked', bar: 12, why: 'late', text: 'its score was still being read' };
    for (const broken of [
      { ...lacked, why: 'muted' },
      { ...lacked, why: undefined },
      { ...lacked, bar: 1.5 },
      { ...lacked, bar: '12' },
      { ...lacked, text: undefined },
      { ...lacked, text: 7 },
    ])
      expect(readClientMessage(broken), JSON.stringify(broken)).toBeNull();
    // A host's reader drops it: it is a client's.
    expect(readHostMessage(lacked)).toBeNull();
  });

  it('reads a channel voice message of every status byte, its data bytes each of every value, and refuses every other (minor 4)', () => {
    // Every status byte, 0x00 to 0xFF: a channel voice message's is 0x80 to 0xEF, one data byte after 0xC and 0xD.
    for (let status = 0; status <= 0xff; status++) {
      const voice = status >= 0x80 && status <= 0xef;
      const one = status >> 4 === 0xc || status >> 4 === 0xd;
      const hex = status.toString(16);
      expect(isChannelVoice([status, 0]), hex).toBe(voice && one);
      expect(isChannelVoice([status, 0, 127]), hex).toBe(voice && !one);
      expect(isChannelVoice([status]), hex).toBe(false);
      expect(isChannelVoice([status, 0, 0, 0]), hex).toBe(false);
    }
    // Every data byte's value from -1 to 128, in either place.
    for (let data = -1; data <= 128; data++) {
      const fits = data >= 0 && data <= 127;
      expect(isChannelVoice([0x90, data, 64]), String(data)).toBe(fits);
      expect(isChannelVoice([0x90, 60, data]), String(data)).toBe(fits);
      expect(isChannelVoice([0xc0, data]), String(data)).toBe(fits);
    }
    for (const junk of [[0x90, 60.5, 64], ['144', 60, 64], '904064', null, [], {}])
      expect(isChannelVoice(junk), JSON.stringify(junk)).toBe(false);
  });

  it('reads a bridge’s window of up to a played bar’s bound of messages, from a client and relayed, and none past it (minor 4)', () => {
    const messages = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        time: 3 + i / 100,
        bytes: [0x90 + (i % 16), 60, 100],
      }));
    for (const n of [0, 1, PLAYED_MOST]) {
      const midi = { kind: 'midi', id: 'keys', messages: messages(n) };
      expect(readClientMessage(midi), String(n)).toBe(midi);
      expect(readHostMessage(midi), String(n)).toBe(midi);
    }
    const over = { kind: 'midi', id: 'keys', messages: messages(PLAYED_MOST + 1) };
    expect([readClientMessage(over), readHostMessage(over)]).toEqual([null, null]);
    // The rest of a client's bridge kinds go one way: a host's reader drops them.
    for (const m of [
      { kind: 'bridge', id: 'keys', name: 'Ada’s keys' },
      { kind: 'bridge', id: 'keys', name: null },
      { kind: 'take', id: 'c0/keys' },
      { kind: 'untake', id: 'c0/keys' },
    ]) {
      expect(readClientMessage(m), m.kind).toBe(m);
      expect(readHostMessage(m), m.kind).toBeNull();
    }
    const bridges = {
      kind: 'bridges',
      bridges: [{ id: 'c0/keys', name: 'Ada’s keys', player: 'c0' }],
    };
    expect([readHostMessage(bridges), readClientMessage(bridges)]).toEqual([bridges, null]);
  });

  it('drops from a listener what it plays, judges, forgets, nudges or offers, and nothing from a player, every kind a client sends', () => {
    const kinds = [
      'join',
      'judged',
      'played',
      'forget',
      'nudge',
      'ping',
      'lacked',
      'leave',
      'bridge',
      'take',
      'untake',
      'midi',
      'lost',
    ] as const;
    expect(kinds.filter((k) => dropsFrom('listener', k))).toEqual([
      'judged',
      'played',
      'forget',
      'nudge',
      'bridge',
      'midi',
    ]);
    for (const role of ROLES.filter((r) => r !== 'listener'))
      expect(
        kinds.filter((k) => dropsFrom(role, k)),
        role,
      ).toEqual([]);
  });

  it('counts the bars each client lacked by why, every why, and the total a soak reads', () => {
    let counts = {};
    for (const why of LACKED_WHYS) counts = countLacked(counts, 'c0', why);
    counts = countLacked(counts, 'c0', 'late');
    counts = countLacked(counts, 'c1', 'digest');
    expect(counts).toEqual({
      c0: { silent: 1, digest: 1, lock: 1, late: 2 },
      c1: { ...NO_LACKED, digest: 1 },
    });
    expect(lackedIn(counts)).toEqual({ silent: 1, digest: 2, lock: 1, late: 2, bars: 6 });
    expect(lackedIn({})).toEqual({ ...NO_LACKED, bars: 0 });
  });

  it('reads a player’s nudge of each axis it may nudge, up and down, and refuses any other', () => {
    for (const target of NUDGED)
      for (const by of [1, -1]) {
        expect(readClientMessage({ kind: 'nudge', target, by })).toEqual({
          kind: 'nudge',
          target,
          by,
        });
        expect(readHostMessage({ kind: 'nudge', target, by })).toBeNull();
      }
    for (const [target, by] of [
      ['entropy', 1],
      ['tempo', 1],
      [undefined, 1],
      ['sync', 0],
      ['sync', 2],
      ['sync', 0.5],
      ['sync', '1'],
      ['sync', undefined],
    ])
      expect(readClientMessage({ kind: 'nudge', target, by }), `${target} ${by}`).toBeNull();
  });

  it('reads a line of the session’s log, with its fields of their types', () => {
    const line = {
      kind: 'event',
      bar: 16,
      who: 'conductor',
      what: 'moved',
      text: 'The tempo leans to 117.',
    };
    expect(readHostMessage(line)).toEqual(line);
    expect(readHostMessage({ ...line, bar: null, who: 'c0', what: 'joined' })).not.toBeNull();
    expect(readClientMessage(line)).toBeNull();
    for (const [field, value] of [
      ['bar', 1.5],
      ['who', 7],
      ['what', undefined],
      ['text', 7],
    ] as const)
      expect(readHostMessage({ ...line, [field]: value }), field).toBeNull();
    expect(BAND_VOICES).toEqual(['conductor', 'composer', 'muse']);
  });

  it('reads a host’s role message of each role, and refuses any other (#567)', () => {
    for (const role of ROLES) {
      expect(readHostMessage({ kind: 'role', role })).toEqual({ kind: 'role', role });
      expect(readClientMessage({ kind: 'role', role })).toBeNull();
    }
    for (const role of [undefined, 'host', 'co-host', 'Listener', true, null])
      expect(readHostMessage({ kind: 'role', role }), String(role)).toBeNull();
  });

  it("reads a client's message only with the fields its kind carries, of their types", () => {
    const { judgements } = travelling();
    const judgement = judgements[0]!;
    for (const message of [
      { kind: 'join', protocol: PROTOCOL, name: 'Ada' },
      { kind: 'join', protocol: PROTOCOL, name: 'Ada', resume: 'token' },
      { kind: 'join', protocol: PROTOCOL, name: 'Ada', code: '042917' },
      { kind: 'judged', bar: 3, judgement },
      { kind: 'ping', sent: 1.5 },
      ...playedBars(),
      // Any part the band has reads; a host hears the drums and the bass (`heardFrom`).
      { kind: 'played', part: 'bass', bar: 1, notes: [] },
      { kind: 'forget' },
      { kind: 'leave' },
    ])
      expect(readClientMessage(message)).toEqual(message);
    for (const junk of [
      { kind: 'join', protocol: PROTOCOL },
      { kind: 'join', name: 'Ada' },
      { kind: 'join', protocol: String(PROTOCOL), name: 'Ada' },
      { kind: 'join', protocol: PROTOCOL, name: 7 },
      { kind: 'join', protocol: PROTOCOL, name: 'Ada', resume: 7 },
      { kind: 'join', protocol: PROTOCOL, name: 'Ada', code: 42917 },
      { kind: 'join', protocol: PROTOCOL, name: 'Ada', code: null },
      { kind: 'judged', judgement },
      { kind: 'judged', bar: '3', judgement },
      { kind: 'judged', bar: 3.5, judgement },
      { kind: 'judged', bar: 3 },
      { kind: 'judged', bar: 3, judgement: null },
      { kind: 'judged', bar: 3, judgement: { ...judgement, source: undefined } },
      { kind: 'judged', bar: 3, judgement: { ...judgement, kind: 7 } },
      { kind: 'ping' },
      { kind: 'ping', sent: '1' },
      { kind: 'ping', sent: Number.NaN },
      ...playedJunk(),
    ])
      expect(readClientMessage(junk), JSON.stringify(junk)).toBeNull();
  });

  it(`reads a client's played bar of at most ${PLAYED_MOST} notes, and hears the drums or the bass in it, by the player's name`, () => {
    const [played] = playedBars();
    expect(played!.notes).toHaveLength(4);
    const most = { ...played!, notes: Array(PLAYED_MOST).fill(played!.notes[0]) };
    expect(readClientMessage(most)).toEqual(most);
    expect(readClientMessage({ ...most, notes: [...most.notes, played!.notes[0]] })).toBeNull();
    // The host names each note by the player it seated, whatever the client said it was.
    expect(heardFrom(played!, 'Ada')).toEqual(played!.notes.map((n) => ({ ...n, source: 'Ada' })));
    expect(heardFrom({ ...played!, part: 'lead' }, 'Ada')).toEqual([]);
    // and the bass, asked for, where the bar is the bass's (#423), and not the drums of it
    const bass = { ...played!, part: 'bass' as const };
    expect(heardFrom(bass, 'Ada', 'bass')).toEqual(
      bass.notes.map((n) => ({ ...n, source: 'Ada' })),
    );
    expect(heardFrom(bass, 'Ada')).toEqual([]);
    expect(heardFrom(played!, 'Ada', 'bass')).toEqual([]);
    // About 85 bytes a note on the wire, as JSON: a bar of 4 hits is under 400.
    expect(JSON.stringify(played).length).toBeLessThan(400);
  });

  it('admits a client of any minor of version 2, 30 on, and refuses one before it, every protocol from 0 to 40, and one without a name (#460, #553)', () => {
    expect([PROTOCOL, FIRST_PROTOCOL]).toEqual([34, 30]);
    for (let protocol = 0; protocol <= 40; protocol++) {
      expect(sameMajor(protocol), String(protocol)).toBe(protocol >= 30);
      const join = { kind: 'join', protocol, name: 'Ada' } as const;
      expect(refusal(join) === null, String(protocol)).toBe(protocol >= 30);
    }
    for (const protocol of [30.5, Number.NaN])
      expect(refusal({ kind: 'join', protocol, name: 'Ada' }), String(protocol)).toMatch(
        /version 2 .* protocol 30 on/,
      );
    expect(refusal({ kind: 'join', protocol: 29, name: 'Ada' })).toBe(
      'This host speaks version 2 of the session protocol, protocol 30 on, and this app protocol 29: reload it.',
    );
    expect(refusal({ kind: 'join', protocol: FIRST_PROTOCOL, name: '  ' })).toMatch(/name/);
    expect(sameMajor('31')).toBe(false);
  });

  it('refuses a name a player in the session already goes by, in any case', () => {
    const join = (name: string) => ({ kind: 'join', protocol: PROTOCOL, name }) as const;
    expect(refusal(join('Ada'), ['Bo', 'the host'])).toBeNull();
    expect(refusal(join(' ada '), ['Bo', 'Ada'])).toBe(
      'A player named ada is already in this session. Pick another name.',
    );
  });

  it(`admits a join by a code where the host asks for one (#461): ${CODE_DIGITS} digits, a join without it or with another refused for the code, before its name is looked at`, () => {
    const join = (code?: string, name = 'Ada') =>
      ({
        kind: 'join',
        protocol: PROTOCOL,
        name,
        ...(code === undefined ? {} : { code }),
      }) as const;
    // An open session, as every session was before: a code or none, it admits.
    expect(refusal(join())).toBeNull();
    expect(refusal(join('123456'))).toBeNull();
    // By code: the code, trimmed as a phone's keyboard may pad it, admits; another is refused,
    // a part of it and the code with more besides alike.
    expect(refusal(join('042917'), [], '042917')).toBeNull();
    expect(refusal(join(' 042917 '), [], '042917')).toBeNull();
    for (const code of ['042918', '42917', '0429170', '042 917', '0', '04291', '42917 0'])
      expect(refusal(join(code), [], '042917'), code).toBe(CODE_WRONG);
    // None is no refusal: such a join is seated to listen (`admit`), a minor before this one's too.
    for (const code of [undefined, '', '  ']) expect(refusal(join(code), [], '042917')).toBeNull();
    expect(refusal({ kind: 'join', protocol: 31, name: 'Ada' }, [], '042917')).toBeNull();
    // The code is looked at before the name, so a wrong one learns nothing of who is in it.
    expect(refusal(join('000000', 'Bo'), ['Bo'], '042917')).toBe(CODE_WRONG);
    expect(refusal(join(undefined, ' '), [], '042917')).toMatch(/name/);
    // A version before is refused for the version, whatever it carries.
    expect(refusal({ ...join('042917'), protocol: 29 }, [], '042917')).toMatch(/version/);
    // Each says so in words of its own, which name the code.
    expect(new Set([CODE_LISTENS, CODE_LOCKED, CODE_WRONG]).size).toBe(3);
    for (const why of [CODE_LISTENS, CODE_LOCKED, CODE_WRONG]) expect(why).toMatch(/code/);
  });

  it(`counts the wrong codes of the last ${WRONG_CODES.seconds} s, ${WRONG_CODES.count} of them holding every code off`, () => {
    expect(WRONG_CODES).toEqual({ count: 5, seconds: 60 });
    expect(wrongCodesWithin([0, 10, 59.9, 60, 100], 119.95)).toEqual([60, 100]);
    expect(wrongCodesWithin([0, 10, 20], 60)).toEqual([10, 20]);
    expect(wrongCodesWithin([], 5)).toEqual([]);
  });

  it(`draws a code of ${CODE_DIGITS} digits from random words, each digit as likely as another`, () => {
    expect(CODE_DIGITS).toBe(6);
    expect(codeOf(() => 0)).toBe('000000');
    expect(codeOf(() => 42_917)).toBe('042917');
    expect(codeOf(() => 999_999)).toBe('999999');
    // A word past the last whole million of 2^32 is drawn again, so no code is likelier than another.
    const words = [4_294_967_295, 4_294_000_000, 1_000_123];
    expect(codeOf(() => words.shift()!)).toBe('000123');
    expect(words).toEqual([]);
  });

  it('keeps a player by id in a source, and reads it out by name', () => {
    const players = { c7: 'Ada', host: 'Bo' };
    const keys = playerSource('c7', 'the computer keys');
    expect(playerOf(keys)).toBe('c7');
    expect(sourceName(keys, players)).toBe("Ada's computer keys");
    expect(sourceName(playerSource('host', 'LK Mini/1'), players)).toBe("Bo's LK Mini/1");
    // Two players of one name would still be two sources; one unknown reads as someone.
    expect(playerSource('c8', 'the computer keys')).not.toBe(keys);
    expect(sourceName(playerSource('c9', 'the drum pads'), players)).toBe("someone's drum pads");
    // Outside a session a source is the bare instrument.
    expect(playerOf('the computer keys')).toBeNull();
    expect(sourceName('the computer keys', players)).toBe('the computer keys');
  });

  it(`holds the shapes that travel as protocol ${PROTOCOL} has them: a change bumps PROTOCOL`, () => {
    // A conduct's offer, a judgement and the Muse's log carry the engine's own types. If this
    // fails, their shape changed: bump PROTOCOL, a minor where the change only adds (#460),
    // and record the shape here.
    const { bars, judgements, log, memory } = travelling();
    expect(bars.some((b) => b.bar.offer !== null)).toBe(true);
    expect(memory.length).toBeGreaterThan(0);
    expect(log.some((l) => l.recognised.length > 0)).toBe(true);
    const conducts = bars.map((sent, i) => ({ kind: 'conduct', ...conductOf(sent, `d${i}`) }));
    expect({
      protocol: PROTOCOL,
      conduct: shapeOf(conducts),
      judgement: shapeOf(judgements),
      log: shapeOf(log),
      memory: shapeOf(memory),
      played: shapeOf(playedBars()),
    }).toEqual(SHAPES);
    // The session contract (yggi/music-commons `contracts/session`) states the shapes of a
    // judgement, the Muse's log and memory and a played bar as protocol 34 has them.
    const { judgement, log: hubLog, memory: hubMemory, played } = hub.shapes;
    expect({ judgement, log: hubLog, memory: hubMemory, played }).toEqual({
      judgement: SHAPES.judgement,
      log: SHAPES.log,
      memory: SHAPES.memory,
      played: SHAPES.played,
    });
  });
});

/** A played bar that isn't one: each field missing or of another type, in turn. */
function playedJunk(): unknown[] {
  const [played] = playedBars();
  const note = played!.notes[0]!;
  const notes = (changed: Record<string, unknown>) => ({
    ...played,
    notes: [{ ...note, ...changed }],
  });
  return [
    { ...played, part: undefined },
    { ...played, part: 'kazoo' },
    { ...played, bar: undefined },
    { ...played, bar: 1.5 },
    { ...played, notes: undefined },
    { ...played, notes: 'kick' },
    { ...played, notes: [null] },
    notes({ note: undefined }),
    notes({ note: 36.5 }),
    notes({ note: 128 }),
    notes({ velocity: '100' }),
    notes({ velocity: -1 }),
    notes({ velocity: 128 }),
    notes({ source: 7 }),
    notes({ position: Number.POSITIVE_INFINITY }),
    notes({ position: undefined }),
    notes({ end: undefined }),
    notes({ end: Number.NaN }),
  ];
}

const SHAPES = {
  protocol: 34,
  conduct: [
    'bar: number',
    'entropy: number',
    'foreseen: string',
    'kind: string',
    'offer.bar: number',
    'offer.level: number',
    'offer.motif.accents[]: number',
    'offer.motif.accidentals[]: number',
    'offer.motif.cycle: number',
    'offer.motif.degrees[]: null',
    'offer.motif.degrees[]: number',
    'offer.motif.onsets[]: number',
    'offer.source: string',
    'offer: null',
    'seed: number',
    'start: number',
  ],
  judgement: [
    'confidence: number',
    'count: number',
    'kind: string',
    'level: number',
    'motif.accents[]: number',
    'motif.accidentals[]: number',
    'motif.cycle: number',
    'motif.degrees[]: null',
    'motif.degrees[]: number',
    'motif.onsets[]: number',
    'origin: number',
    'source: string',
  ],
  log: [
    'bar: number',
    'forgot: null',
    'forgot: string',
    'judgements[].confidence: number',
    'judgements[].kind: string',
    'judgements[].level: number',
    'judgements[].motif.accents[]: number',
    'judgements[].motif.accidentals[]: number',
    'judgements[].motif.cycle: number',
    'judgements[].motif.degrees[]: null',
    'judgements[].motif.degrees[]: number',
    'judgements[].motif.onsets[]: number',
    'judgements[].origin: number',
    'judgements[].source: string',
    'offer.bar: number',
    'offer.level: number',
    'offer.motif.accents[]: number',
    'offer.motif.accidentals[]: number',
    'offer.motif.cycle: number',
    'offer.motif.degrees[]: null',
    'offer.motif.degrees[]: number',
    'offer.motif.onsets[]: number',
    'offer.source: string',
    'offer: null',
    'recognised[].of.bar: number',
    'recognised[].of.source: string',
    'recognised[].op.late: number',
    'recognised[].op.mirror: boolean',
    'recognised[].op.rev: boolean',
    'recognised[].op.strans: number',
    'recognised[].source: string',
  ],
  memory: [
    'bar: number',
    'heard: number',
    'motif.accents[]: number',
    'motif.accidentals[]: number',
    'motif.cycle: number',
    'motif.degrees[]: null',
    'motif.degrees[]: number',
    'motif.onsets[]: number',
    'source: string',
    'weight: number',
  ],
  played: [
    'bar: number',
    'kind: string',
    'notes[].end: null',
    'notes[].end: number',
    'notes[].note: number',
    'notes[].position: number',
    'notes[].source: string',
    'notes[].velocity: number',
    'part: string',
  ],
};
