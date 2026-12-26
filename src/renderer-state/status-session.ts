// ClipDock renderer status session: host-status refresh flights.
// Pure and DOM-free; the renderer keeps timers, DOM and IPC.

export interface StatusFlight { readonly generation: number; readonly epoch: number }

export class StatusRefreshSession {
  #inFlight = false;
  #trailing = false;
  #generation = 0;
  #epoch = 0;

  get inFlight(): boolean { return this.#inFlight; }

  // Null while a flight is running: the request is folded into one trailing refresh.
  begin(): StatusFlight | null {
    if (this.#inFlight) { this.#trailing = true; return null; }
    this.#inFlight = true;
    return { generation: this.#generation, epoch: ++this.#epoch };
  }

  accepts(flight: StatusFlight): boolean { return flight.epoch === this.#epoch && flight.generation === this.#generation; }
  holds(flight: StatusFlight): boolean { return flight.epoch === this.#epoch; }
  expire(): void { this.#epoch += 1; }
  invalidate(): void { this.#generation += 1; }

  release(): boolean {
    this.#inFlight = false;
    if (!this.#trailing) return false;
    this.#trailing = false;
    return true;
  }
}
