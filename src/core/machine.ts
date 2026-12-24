/** Escape states, in the order they happen. RESETTING can be reached from any of them. */
export type EscapeState = 'SEALED' | 'STRAINING' | 'BREACHING' | 'FLOODING' | 'SETTLED' | 'RESETTING';

const NEXT: Record<EscapeState, readonly EscapeState[]> = {
  SEALED: ['STRAINING', 'RESETTING'],
  STRAINING: ['BREACHING', 'RESETTING'],
  BREACHING: ['FLOODING', 'RESETTING'],
  FLOODING: ['SETTLED', 'RESETTING'],
  SETTLED: ['RESETTING'],
  RESETTING: ['SEALED'],
};

export class EscapeMachine {
  state: EscapeState = 'SEALED';
  private readonly listeners = new Set<(s: EscapeState, from: EscapeState) => void>();

  /** Returns false and changes nothing when the move is not allowed, so repeats are harmless. */
  go(to: EscapeState): boolean {
    if (!NEXT[this.state].includes(to)) return false;
    const from = this.state;
    this.state = to;
    for (const fn of this.listeners) fn(to, from);
    return true;
  }

  on(fn: (s: EscapeState, from: EscapeState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
