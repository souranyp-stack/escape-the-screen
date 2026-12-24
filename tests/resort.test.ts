import { describe, expect, it } from 'vitest';
import { iso, quote, today } from '../src/resort/booking';
import { heroLayout, near } from '../src/resort/layout';

const stay = (o = {}) => ({ villa: 'reef', from: '2027-03-10', to: '2027-03-12', guests: 2, ...o }), first = 20000;
describe('booking', () => {
  it('prices the nights, one free from the fourth', () => {
    const n = (to: string) => { const a = quote(stay({ to }), first); if (!a.ok) throw new Error(a.why); return [a.quote.nights, a.quote.free, a.quote.total]; };
    expect(n('2027-03-12')).toEqual([2, 0, 840]); expect(n('2027-03-13')).toEqual([3, 0, 1260]); expect(n('2027-03-14')).toEqual([4, 1, 1260]);
    expect(n('2027-04-09')).toEqual([30, 1, 29 * 420]); // over a clock change
  });
  it('says which field is wrong', () => {
    const f = (o: object, from = first) => { const a = quote(stay(o), from); return a.ok ? '' : a.field; };
    expect([f({ from: '' }), f({ to: '' }), f({ to: '2027-03-10' }), f({ guests: 3 }), f({ villa: 'x' }), f({ from: '2027-13' }), f({ from: '2020-01-01' }, today())]).toEqual(['from', 'to', 'to', 'villa', 'villa', 'from', 'from']);
    expect(quote(stay({ guests: 5 }), first)).toMatchObject({ why: 'The Reef villa sleeps 2. The Cliff villa has room for 5.' });
  });
  it('writes plain days', () => { expect(iso(today(new Date(2026, 11, 23, 23, 59)))).toBe('2026-12-23'); });
});
describe('hero layout', () => {
  for (const [w, h] of [[1440, 900], [1920, 1080], [2560, 1440], [1280, 720], [1024, 768], [844, 390], [768, 1024], [390, 844], [360, 640], [320, 568]] as const) it(`${w}x${h} keeps everything on the page and in order`, () => {
    const l = heroLayout(w, h), { box } = l;
    expect(box.left).toBeGreaterThanOrEqual(0); expect(box.left + box.width).toBeLessThanOrEqual(w); expect(box.top).toBeGreaterThan(64); expect(box.top + box.height).toBeLessThan(l.hero);
    l.cards.forEach((c, i) => {
      expect(c.px.left).toBeGreaterThanOrEqual(0); expect(c.px.left + c.px.width).toBeLessThanOrEqual(w); expect(c.px.top).toBeGreaterThan(l.hero); expect(c.px.top + c.px.height).toBeLessThan(l.formTop);
      if (i) expect(c.px.left).toBeGreaterThan(l.cards[i - 1]!.px.left + l.cards[i - 1]!.px.width);
      // The board in the room and the rectangle on the page are the same place.
      expect((c.x - l.view.left * 1) * 0 + (c.x * near(c.z) - l.view.left) * l.ppu).toBeCloseTo(c.px.left + c.px.width / 2, 3);
    });
    expect((l.view.top - l.view.bottom) * l.ppu).toBeCloseTo(l.stage, 3);
    expect(Math.sqrt((2 * (l.raise! + 1)) / 9.81)).toBeLessThan(170 / 120); // the fall is followed all the way down
  });
});
