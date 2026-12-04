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
  it('opens 20 of the 24 presets on more than one fragment of some member across the seeds', () => {
    expect(COUNTS).toHaveLength(24);
    // (21 before #761 read the twelve-bar blues, Blues shuffle's own, which alone is on offer there now, where it opened
    // its harmony on 5)
    expect(COUNTS.filter((c) => MEMBERS.some((m) => c.opened[m] > 1))).toHaveLength(20);
  });

  it('opens the lead most widely, cells placing a style’s lead lines nearest together: 44 openings, up to 5 at Acid', () => {
    // (the harmony 41 before #761 read the twelve-bar blues)
    expect(MEMBERS.map(opened)).toEqual([27, 27, 44, 37]);
    expect(wider('lead')).toHaveLength(13);
    expect(Math.max(...COUNTS.map((c) => c.opened.lead))).toBe(5);
    expect(COUNTS.find((c) => c.opened.lead === 5)!.preset).toBe('Acid');
  });

  it('opens the drums and the bass on one alone where a preset’s own lies a tenth clear of the next, as most do', () => {
    expect(wider('rhythm')).toEqual(['Spooky', 'Happy hardcore', 'Elektro']);
    expect(wider('bass')).toEqual(['Spooky', 'Sea shanty', 'March']);
  });

  it('plays as many fragments over the sections as the ladder moves on to', () => {
    // (the harmony 150 before #761 read the twelve-bar blues; 67 before its ladder varied a progression, #761: a
    // variation is a fragment of its own; 153 before a mode's vamps drawn in the order cells' ask gives them, #761)
    expect(MEMBERS.map(played)).toEqual([437, 422, 494, 155]);
  });
});
