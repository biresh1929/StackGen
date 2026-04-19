/**
 * Rotates between multiple Groq API keys.
 * Two strategies:
 *  - advance(): round-robin after every successful call — spreads load evenly
 *  - rotate(): immediate switch on 429 — instant failover, no waiting
 *
 * With 2 keys from different Groq accounts: 2× the free-tier TPM.
 */
export class KeyRotator {
  private keys: string[];
  private current = 0;

  constructor(prefix: string, ...keys: (string | undefined | null)[]) {
    this.keys = keys.filter((k): k is string => typeof k === 'string' && k.startsWith(prefix));
    if (this.keys.length === 0) throw new Error('No valid API keys provided');
  }

  get apiKey(): string {
    return this.keys[this.current];
  }

  get count(): number {
    return this.keys.length;
  }

  /** Round-robin after each successful call — call this on every success. */
  advance(): void {
    if (this.keys.length > 1) {
      this.current = (this.current + 1) % this.keys.length;
    }
  }

  /** Immediate switch on 429. Returns true if a different key is now active. */
  rotate(): boolean {
    if (this.keys.length <= 1) return false;
    this.current = (this.current + 1) % this.keys.length;
    return true;
  }

  reset(): void {
    this.current = 0;
  }
}
