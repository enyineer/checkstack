import type { TwilioCallRow } from "../schema";
import type { CallPatch, TwilioCallStore } from "../store";

/**
 * An in-memory {@link TwilioCallStore} for unit tests. `locked` serializes per
 * call with a promise chain, like the real lock, so concurrency tests mean
 * something. A throwing section rolls back (no patch applied).
 */
export function createMemoryCallStore(): TwilioCallStore & {
  rows: Map<string, TwilioCallRow>;
} {
  const rows = new Map<string, TwilioCallRow>();
  const chains = new Map<string, Promise<unknown>>();
  return {
    rows,
    async begin({ callId }) {
      const existing = rows.get(callId);
      if (existing) return { created: false, row: existing };
      const row: TwilioCallRow = {
        callId,
        callSid: null,
        turn: 0,
        lastResponse: null,
        seenStatuses: [],
        pending: null,
        fillers: { first: 0, longer: 0 },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      rows.set(callId, row);
      return { created: true, row };
    },
    async find({ callId }) {
      return rows.get(callId);
    },
    async hasSid({ callSid }) {
      return [...rows.values()].some((row) => row.callSid === callSid);
    },
    async setSid({ callId, callSid }) {
      const row = rows.get(callId);
      if (row) rows.set(callId, { ...row, callSid });
    },
    async locked<T>({
      callId,
      run,
    }: {
      callId: string;
      run: (row: TwilioCallRow) => Promise<{ result: T; patch?: CallPatch }>;
    }) {
      const previous = chains.get(callId) ?? Promise.resolve();
      const current = previous.then(async () => {
        const row = rows.get(callId);
        if (!row) return;
        const { result, patch } = await run(row);
        if (patch)
          rows.set(callId, { ...row, ...patch, updatedAt: new Date() });
        return result;
      });
      chains.set(
        callId,
        current.catch(() => {}),
      );
      return current;
    },
    async prune({ before }) {
      for (const [id, row] of rows) if (row.createdAt < before) rows.delete(id);
    },
  };
}
