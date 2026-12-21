import { describe, expect, it } from 'vitest';
import { MEMBERS, type Member, offerCount } from './offer.ts';
import { PRESETS } from '../src/style.ts';

// E48 (#540): the numbers are literals, to be moved by the change that moves them. Where every member took the nearest,
// each opened every seed on one fragment at every preset: 24 a member.
const COUNTS = PRESETS.map(offerCount);
const opened = (member: Member) => COUNTS.reduce((n, c) => n + c.opened[member], 0);
const played = (member: Member) => COUNTS.reduce((n, c) => n + c.played[member], 0);
const wider = (member: Member) => COUNTS.filter((c) => c.opened[member] > 1).map((c) => c.preset);

describe('the offer in every facet, 8 seeds of 32 sections at each preset (E48, #540)', () => {
  it('opens 21 of the 24 presets on more than one fragment of some member across the seeds', () => {
    expect(COUNTS).toHaveLength(24);
    // (Blues shuffle again since cells v0.39.0, its harmony opening on the twelve-bar or the quick-change blues; 20
    // before, and 21 before #761 read the twelve-bar blues, Blues shuffle's own, which alone is on offer there now, where it opened
    // its harmony on 5)
    expect(COUNTS.filter((c) => MEMBERS.some((m) => c.opened[m] > 1))).toHaveLength(21);
  });

  it('opens the lead most widely, cells placing a style’s lead lines nearest together: 45 openings, up to 5 at Acid', () => {
    // (the harmony 39 before cells v0.39.0's quick-change blues; 41 before #761 read the twelve-bar blues; 27, 27, 44 and 37 before cells v0.37.0, where a style's name
    // carries its area, cells decision 132: Deep house lies in Synth-pop's area, so what is placed at Synth-pop is on
    // offer there at 0 too)
    // (28, 27, 45 and 40, the lead wider at 13 presets, before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect(MEMBERS.map(opened)).toEqual([29, 29, 46, 42]);
    expect(wider('lead')).toHaveLength(14);
    expect(Math.max(...COUNTS.map((c) => c.opened.lead))).toBe(5);
    expect(COUNTS.find((c) => c.opened.lead === 5)!.preset).toBe('Acid');
  });

  it('opens the drums and the bass on one alone where a preset’s own lies a tenth clear of the next, as most do', () => {
    // (Deep house since cells v0.37.0, whose Synth-pop drums it finds at 0 in Synth-pop's area, cells decision 132)
    // (Dark ambient's drums and Happy hardcore's bass since cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect(wider('rhythm')).toEqual([
      'Deep house',
      'Spooky',
      'Happy hardcore',
      'Elektro',
      'Dark ambient',
    ]);
    expect(wider('bass')).toEqual(['Spooky', 'Happy hardcore', 'Sea shanty', 'March']);
  });

  it('plays as many fragments over the sections as the ladder moves on to', () => {
    // (the harmony 150 before #761 read the twelve-bar blues; 67 before its ladder varied a progression, #761: a
    // variation is a fragment of its own; 153 before a mode's vamps drawn in the order cells' ask gives them, #761; 437, 422, 494
    // and 155 before cells v0.37.0, where a style's name carries its area, cells decision 132; the drums 436 before cells
    // v0.37.2, whose Trip-hop drums weigh 1, not 0.5, yggi/cells#774)
    // (the harmony 252 before cells v0.39.0's quick-change blues; [435, 422, 492, 151] before a contrast with only A's on offer played A's, the owner's ruling of 2026-12-20)
    // ([435, 422, 492, 245] before cells v0.40.0, where an area's edge is blended over a reach, yggi/cells decision 145)
    expect(MEMBERS.map(played)).toEqual([430, 417, 487, 229]);
  });
});
