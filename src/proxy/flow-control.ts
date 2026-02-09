/**
 * Manages SSH channel window size for flow control.
 *
 * Replaces the Rust AwaitableAtomicU64 with a simpler promise-based approach.
 * Writers wait for available window space; the read loop adds to the window
 * when the remote end sends WINDOW_ADJUST messages.
 */
export class WindowSize {
  private value: number;
  private waiters: Array<(v: number) => void> = [];

  constructor(initialValue: number = 0) {
    this.value = initialValue;
  }

  /**
   * Add to the window size (called when receiving WINDOW_ADJUST).
   */
  add(n: number): void {
    this.value += n;
    // Wake up any waiting writers
    while (this.waiters.length > 0 && this.value > 0) {
      const resolve = this.waiters.shift()!;
      resolve(this.value);
    }
  }

  /**
   * Try to consume up to `n` bytes from the window.
   * Returns the number of bytes actually consumed (may be less than requested).
   */
  consume(n: number): number {
    const consumed = Math.min(n, this.value);
    this.value -= consumed;
    return consumed;
  }

  /**
   * Wait until the window has available space, then return the current value.
   */
  async waitForAvailable(): Promise<number> {
    if (this.value > 0) {
      return this.value;
    }
    return new Promise<number>(resolve => {
      this.waiters.push(resolve);
    });
  }

  get current(): number {
    return this.value;
  }
}
