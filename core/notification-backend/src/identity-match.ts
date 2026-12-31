/**
 * Pure matching and reconciliation for personal channel identities (directory
 * discovery). No I/O: the sync job feeds it the directory, the people and the
 * stored rows, and applies the operations it returns. Every rule the owner asked
 * for lives here and is unit-tested:
 *
 * - Only a trustworthy key is matched: a VERIFIED, non-placeholder email, or a
 *   sign-in account id the admin chose to map.
 * - Unique both ways: two directory entries with the same value give no
 *   suggestion (ambiguous); one address claimed by two people is a conflict,
 *   listed for the admin, with no suggestion for anyone.
 * - A suggestion is only a suggestion. Nothing becomes active here, except the
 *   legacy guess confirmed by the directory at upgrade (see `planLegacyGuess`).
 * - Re-validation: an active identity that came from a match pauses when the
 *   match changes; any active identity pauses when the directory (fully listed)
 *   no longer has the address, and resumes when it is back.
 */

export type IdentityRowStatus = "active" | "suggested" | "paused" | "declined";
export type IdentityPauseReason = "not-found" | "changed";

/** The stored row fields reconciliation needs. */
export interface IdentityRowState {
  userId: string;
  status: IdentityRowStatus;
  addressKey: string;
  matchedBy: string | null;
  reason: string | null;
}

/** One directory entry, reduced to what matching needs. */
export interface DirectoryCandidate<TAddress> {
  address: TAddress;
  addressKey: string;
  displayName?: string;
  /** The mapped field's value, normalized (trimmed, lower-cased); absent when empty. */
  value?: string;
}

/** A person and the key they are matched by (absent: not matchable). */
export interface MatchablePerson {
  userId: string;
  key?: string;
}

export type PersonMatch<TAddress> =
  | { kind: "match"; candidate: DirectoryCandidate<TAddress> }
  | { kind: "none" }
  | { kind: "ambiguous" }
  | { kind: "conflict"; addressKey: string };

/** Normalize a value for comparison: trimmed and lower-cased; empty is absent. */
export function normalizeMatchValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim().toLowerCase();
  return trimmed || undefined;
}

/**
 * The key a person is matched by, or `undefined` when they have no trustworthy
 * one. Email mode only ever uses a verified, non-placeholder email.
 */
export function personMatchKey({
  mode,
  email,
  emailVerified,
  emailIsPlaceholder,
  accountId,
}: {
  mode: "email" | "account";
  email: string;
  emailVerified: boolean;
  emailIsPlaceholder: boolean;
  accountId?: string;
}): string | undefined {
  if (mode === "account") return normalizeMatchValue(accountId);
  if (!emailVerified || emailIsPlaceholder) return undefined;
  return normalizeMatchValue(email);
}

/**
 * Match people to directory entries, unique both ways. `claimedElsewhere` maps
 * an address key to the users whose ACTIVE identity already uses it: a match
 * onto an address someone else proved is a conflict, never a suggestion.
 */
export function matchPeople<TAddress>({
  people,
  candidates,
  claimedElsewhere,
}: {
  people: MatchablePerson[];
  candidates: DirectoryCandidate<TAddress>[];
  claimedElsewhere: Map<string, Set<string>>;
}): {
  matches: Map<string, PersonMatch<TAddress>>;
  conflicts: Map<string, Set<string>>;
} {
  const byValue = new Map<string, DirectoryCandidate<TAddress>[]>();
  for (const candidate of candidates) {
    if (!candidate.value) continue;
    const list = byValue.get(candidate.value) ?? [];
    list.push(candidate);
    byValue.set(candidate.value, list);
  }

  const provisional = new Map<string, PersonMatch<TAddress>>();
  const claims = new Map<string, Set<string>>();
  for (const person of people) {
    const list = person.key ? byValue.get(person.key) : undefined;
    if (!list || list.length === 0) {
      provisional.set(person.userId, { kind: "none" });
      continue;
    }
    // The same address listed twice is still one address.
    const distinct = new Map(list.map((c) => [c.addressKey, c]));
    if (distinct.size > 1) {
      provisional.set(person.userId, { kind: "ambiguous" });
      continue;
    }
    const [candidate] = distinct.values();
    provisional.set(person.userId, { kind: "match", candidate });
    const set = claims.get(candidate.addressKey) ?? new Set<string>();
    set.add(person.userId);
    claims.set(candidate.addressKey, set);
  }

  const conflicts = new Map<string, Set<string>>();
  for (const [addressKey, users] of claims) {
    const others = [...(claimedElsewhere.get(addressKey) ?? [])].filter(
      (userId) => !users.has(userId),
    );
    if (users.size > 1 || others.length > 0) {
      conflicts.set(addressKey, new Set([...users, ...others]));
    }
  }

  const matches = new Map<string, PersonMatch<TAddress>>();
  for (const [userId, match] of provisional) {
    if (match.kind === "match" && conflicts.has(match.candidate.addressKey)) {
      matches.set(userId, {
        kind: "conflict",
        addressKey: match.candidate.addressKey,
      });
    } else {
      matches.set(userId, match);
    }
  }
  return { matches, conflicts };
}

export type ReconcileOperation<TAddress> =
  | {
      op: "suggest";
      userId: string;
      candidate: DirectoryCandidate<TAddress>;
      vouched: boolean;
      /** A different suggestion than before (reset prompt / snooze). */
      fresh: boolean;
    }
  | { op: "remove-suggestion"; userId: string }
  | { op: "pause"; userId: string; reason: IdentityPauseReason }
  | { op: "resume"; userId: string }
  | { op: "checked"; userId: string };

/**
 * Turn a sync's matches into row operations. `directoryKeys` is the set of
 * every address the directory listed, or `undefined` when the listing did not
 * complete (then nothing is paused or resumed for being missing).
 */
export function reconcileIdentities<TAddress>({
  rows,
  matches,
  matchedBy,
  vouch,
  directoryKeys,
}: {
  rows: IdentityRowState[];
  matches: Map<string, PersonMatch<TAddress>>;
  /** The current match rule; an active row made by a different rule is not re-checked against it. */
  matchedBy: string | undefined;
  vouch: boolean;
  directoryKeys: Set<string> | undefined;
}): ReconcileOperation<TAddress>[] {
  const operations: ReconcileOperation<TAddress>[] = [];
  const rowByUser = new Map(rows.map((row) => [row.userId, row]));
  // The address the person's key points at now (a conflict still points at it:
  // a proven identity is not paused because someone else ALSO matches it).
  const matchKeyOf = (userId: string): string | undefined => {
    const match = matches.get(userId);
    if (match?.kind === "match") return match.candidate.addressKey;
    if (match?.kind === "conflict") return match.addressKey;
    return undefined;
  };
  const inDirectory = (key: string): boolean | undefined =>
    directoryKeys ? directoryKeys.has(key) : undefined;

  for (const row of rows) {
    switch (row.status) {
      case "active": {
        const followsRule =
          row.matchedBy !== null && matchedBy !== undefined && row.matchedBy === matchedBy;
        // Gone from the directory is the clearer reason, so it wins.
        if (inDirectory(row.addressKey) === false) {
          operations.push({ op: "pause", userId: row.userId, reason: "not-found" });
        } else if (
          followsRule &&
          matches.has(row.userId) &&
          matchKeyOf(row.userId) !== row.addressKey
        ) {
          operations.push({ op: "pause", userId: row.userId, reason: "changed" });
        } else {
          operations.push({ op: "checked", userId: row.userId });
        }
        break;
      }
      case "paused": {
        const followsRule =
          row.matchedBy !== null && matchedBy !== undefined && row.matchedBy === matchedBy;
        if (row.reason === "not-found" && inDirectory(row.addressKey) === true && (!followsRule || matchKeyOf(row.userId) === row.addressKey)) {
            operations.push({ op: "resume", userId: row.userId });
          }
        // A "changed" pause waits for the person: the address may belong to
        // someone else now, so only a fresh proof turns it back on.
        break;
      }
      case "suggested":
      case "declined": {
        const match = matches.get(row.userId);
        if (match?.kind === "match") {
          const same = match.candidate.addressKey === row.addressKey;
          if (row.status === "declined" && same) break; // "Not me" sticks
          operations.push({
            op: "suggest",
            userId: row.userId,
            candidate: match.candidate,
            vouched: vouch,
            fresh: !same || row.status === "declined",
          });
        } else if (row.status === "suggested" && matches.has(row.userId)) {
          operations.push({ op: "remove-suggestion", userId: row.userId });
        }
        break;
      }
    }
  }

  for (const [userId, match] of matches) {
    if (rowByUser.has(userId) || match.kind !== "match") continue;
    operations.push({
      op: "suggest",
      userId,
      candidate: match.candidate,
      vouched: vouch,
      fresh: true,
    });
  }
  return operations;
}

/** From this many on, a directory that lost most connected people is not believed. */
const MASS_PAUSE_MIN = 3;

/**
 * Why a listing that came back without an error still cannot be the whole
 * directory: it is empty, or most of the connected people are missing from it.
 * A system answers like that while it is filled again, or when it hides people
 * from our token.
 */
export function implausibleListing({
  entryCount,
  activeCount,
  missingCount,
}: {
  entryCount: number;
  /** Active identities, and how many of them the listing does not contain. */
  activeCount: number;
  missingCount: number;
}): string | undefined {
  if (entryCount === 0) {
    return "The directory lists nobody. Check that the token may read people. Nothing was changed.";
  }
  if (missingCount >= MASS_PAUSE_MIN && missingCount * 2 > activeCount) {
    return `${missingCount} of ${activeCount} connected people are missing from the directory. Check that it is complete and that the token may read everyone. Nothing was changed.`;
  }
  return undefined;
}

/**
 * Upgrade from the old guess: a person who saved nothing was reached at a
 * GUESSED address. It stays active only when the directory confirms it, i.e.
 * the person's own match (by verified email) IS the guessed address. Otherwise
 * the normal suggestion flow applies.
 */
export function planLegacyGuess({
  guessKey,
  match,
}: {
  guessKey: string | undefined;
  match: PersonMatch<unknown> | undefined;
}): "activate" | "suggest" {
  return guessKey !== undefined &&
    match?.kind === "match" &&
    match.candidate.addressKey === guessKey
    ? "activate"
    : "suggest";
}
