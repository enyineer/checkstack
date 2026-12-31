/** The bucket for everything that is not listed under its own key. */
export const OTHER_KEY = "other";
/** Buckets with fewer installations are never published by name. */
export const K_ANONYMITY_THRESHOLD = 5;
/**
 * How many keys one tally lists. Far above what real instances send; the keys
 * come from the reports, so without a limit they could fill the memory.
 */
export const MAX_TALLY_KEYS = 2000;

/** The installations of one key, one bit each. */
class InstallationSet {
  size = 0;
  private bits = new Uint8Array(0);

  add(installation: number): void {
    const byte = installation >> 3;
    const mask = 1 << (installation & 7);
    if (byte >= this.bits.length) {
      const grown = new Uint8Array(Math.max(byte + 1, this.bits.length * 2));
      grown.set(this.bits);
      this.bits = grown;
    }
    const current = this.bits[byte] ?? 0;
    if (current & mask) return;
    this.bits[byte] = current | mask;
    this.size++;
  }

  addAll(other: InstallationSet): void {
    for (const [byte, value] of other.bits.entries()) {
      for (let bit = 0; bit < 8; bit++) {
        if (value & (1 << bit)) this.add(byte * 8 + bit);
      }
    }
  }
}

export interface TallyEntry {
  total: number;
  installations: InstallationSet;
}

export const newEntry = (): TallyEntry => ({
  total: 0,
  installations: new InstallationSet(),
});

/** Add `from` to `into`. */
export function mergeEntry({
  into,
  from,
}: {
  into: TallyEntry;
  from: TallyEntry;
}): void {
  into.total += from.total;
  into.installations.addAll(from.installations);
}

/**
 * Sums an amount and the distinct installations per key, in bounded memory.
 * When the list is full, the keys only a few installations sent move to
 * `other`. This keeps out what fewer than {@link K_ANONYMITY_THRESHOLD}
 * installations made up. It is no protection against more of them acting
 * together: their keys can fill the list, and real keys that first appear later
 * then count as `other`.
 */
export class Tally {
  readonly entries = new Map<string, TallyEntry>();
  /** The keys that did not fit; null while all of them do. */
  other: TallyEntry | null = null;
  private full = false;

  constructor(private readonly maxKeys: number = MAX_TALLY_KEYS) {}

  add({
    key,
    amount = 1,
    installation,
  }: {
    key: string;
    amount?: number;
    /** The number of the installation, counted from 0. */
    installation: number;
  }): void {
    if (amount <= 0) return;
    const entry = this.entryFor(key);
    entry.total += amount;
    entry.installations.add(installation);
  }

  private entryFor(key: string): TallyEntry {
    const existing = this.entries.get(key);
    if (existing) return existing;
    if (this.entries.size >= this.maxKeys && !this.full) this.moveRareKeys();
    if (this.full) return (this.other ??= newEntry());
    const entry = newEntry();
    this.entries.set(key, entry);
    return entry;
  }

  private moveRareKeys(): void {
    this.other ??= newEntry();
    for (const [key, entry] of this.entries) {
      if (entry.installations.size >= K_ANONYMITY_THRESHOLD) continue;
      mergeEntry({ into: this.other, from: entry });
      this.entries.delete(key);
    }
    // Mostly keys that stay: looking again for every new key would be wasted.
    this.full = this.entries.size > this.maxKeys / 2;
  }

  /** The total per key, with the keys that did not fit under `other`. */
  totals(): Map<string, number> {
    const totals = new Map<string, number>();
    for (const [key, entry] of this.entries) totals.set(key, entry.total);
    if (this.other) {
      totals.set(OTHER_KEY, (totals.get(OTHER_KEY) ?? 0) + this.other.total);
    }
    return totals;
  }
}
