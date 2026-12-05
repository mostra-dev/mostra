/**
 * How long a hosted home works (#251, MT-09): the time `home.activeSeconds` counts. A home is
 * active from a request that carries work (a push, an authoring call, a relayed run, a view, a
 * submission, a state change) until its idle window passes with no other, and while it serves an
 * open page. An owner's binding that only keeps itself alive adds nothing, so an idle connected
 * owner's home counts at most one idle window after its last work.
 */

/** One home's active spans, taken window by window. */
export class ActivityClock {
  /** The current span's start, and when it ends unless work extends it. */
  #since: number | undefined;
  #until = 0;
  /** Time up to which active time was already taken. */
  #counted = 0;
  /** Active time of spans that ended since the last take. */
  #banked = 0;

  /** Work at `at`: the home stays active until `at + windowMs` at least. */
  mark(at: number, windowMs: number): void {
    if (this.#since === undefined || at > this.#until) {
      this.#bank();
      this.#since = at;
    }
    this.#until = Math.max(this.#until, at + windowMs);
  }

  /** The active milliseconds between `from` and `to` not taken yet; later takes start at `to`. */
  take(from: number, to: number): number {
    const span = this.#since === undefined ? 0 : this.#overlap(from, to);
    const ms = this.#banked + span;
    this.#banked = 0;
    this.#counted = Math.max(this.#counted, to);
    return ms;
  }

  /** Whether nothing is left to take and no span is running at `at`. */
  spent(at: number): boolean {
    return (
      this.#banked === 0 &&
      (this.#since === undefined || this.#until <= Math.max(at, this.#counted))
    );
  }

  #bank(): void {
    if (this.#since === undefined) return;
    this.#banked += this.#overlap(-Infinity, Infinity);
  }

  #overlap(from: number, to: number): number {
    const start = Math.max(this.#since ?? 0, this.#counted, from);
    const end = Math.min(this.#until, to);
    return Math.max(0, end - start);
  }
}

/**
 * Whether a frame on the owner's binding only keeps the connection alive (`mostra/ping`, sent
 * every 20 s each way, INTERFACES §18.2): it counts neither as work nor as a relay message.
 */
export function keepsAliveOnly(frame: string): boolean {
  if (frame.length > 256 || !frame.includes("mostra/ping")) return false;
  try {
    const message = JSON.parse(frame) as { method?: unknown; id?: unknown };
    return message.method === "mostra/ping" && message.id === undefined;
  } catch {
    return false;
  }
}
