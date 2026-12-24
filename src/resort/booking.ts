/** Prices and rules of the demo resort. Replace with your own, or send the form to your booking engine. */
export interface Villa { id: string; name: string; sleeps: number; night: number }
export const VILLAS: readonly Villa[] = [
  { id: 'reef', name: 'Reef villa', sleeps: 2, night: 420 },
  { id: 'palm', name: 'Palm villa', sleeps: 4, night: 560 },
  { id: 'cliff', name: 'Cliff villa', sleeps: 6, night: 780 },
];
export interface Stay { villa: string; from: string; to: string; guests: number }
export interface Quote { villa: Villa; nights: number; free: number; total: number }
export type Answer = { ok: true; quote: Quote } | { ok: false; field: keyof Stay; why: string };

const DAY = 86400000;
/** Dates are plain days, so time zones and clock changes cannot add or lose a night. */
export const day = (s: string): number => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) / DAY : NaN; };
export const iso = (d: number): string => new Date(d * DAY).toISOString().slice(0, 10);
export const today = (now = new Date()): number => Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;

/** Four nights or more: one of them is free. */
export function quote(s: Stay, first = today() + 1): Answer {
  const villa = VILLAS.find((v) => v.id === s.villa), a = day(s.from), b = day(s.to);
  if (!Number.isFinite(a)) return { ok: false, field: 'from', why: 'Choose the day you arrive.' };
  if (a < first) return { ok: false, field: 'from', why: 'Arrival can be tomorrow at the earliest.' };
  if (!Number.isFinite(b)) return { ok: false, field: 'to', why: 'Choose the day you leave.' };
  if (b <= a) return { ok: false, field: 'to', why: 'Leave at least one night after you arrive.' };
  if (!villa) return { ok: false, field: 'villa', why: 'Choose a villa.' };
  if (!(s.guests >= 1)) return { ok: false, field: 'guests', why: 'Tell us how many are coming.' };
  if (s.guests > villa.sleeps) { const big = VILLAS.find((v) => v.sleeps >= s.guests); return { ok: false, field: 'villa', why: `The ${villa.name} sleeps ${villa.sleeps}.${big ? ` The ${big.name} has room for ${s.guests}.` : ''}` }; }
  const nights = b - a, free = nights >= 4 ? 1 : 0;
  return { ok: true, quote: { villa, nights, free, total: (nights - free) * villa.night } };
}
export const money = (n: number) => `$${n.toLocaleString('en-US')}`;
