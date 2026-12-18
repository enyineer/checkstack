import { extractErrorMessage } from "@checkstack/common";
import type { ProcedureEmission } from "@checkstack/common";
import type { Signal } from "@checkstack/signal-common";
import type { Logger } from "./types";

type BroadcastFn = <T>(args: {
  signal: Signal<T>;
  payload: T;
}) => Promise<void>;

/** A signal reference from `meta.emits` that carries the full definition. */
function isFullSignal(candidate: {
  id: string;
  pluginId: string;
}): candidate is Signal<unknown> {
  return "payloadSchema" in candidate;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * The `{ signal, payload }` pairs a successful call to a procedure declaring
 * `emits` should broadcast. PURE.
 *
 * - `emits: SIGNAL` (shorthand): the payload is the call's output merged over
 *   its input, parsed through the signal's payload schema (which drops keys the
 *   schema does not name). A payload that fails the schema is reported in
 *   `problems`, never broadcast.
 * - `emits: emitsSignal({ signal, payload })`: the payload function runs on
 *   `{ input, output }`. A throwing function is reported in `problems`.
 */
export function resolveProcedureEmissions({
  emits,
  input,
  output,
}: {
  emits: ProcedureEmission | readonly ProcedureEmission[];
  input: unknown;
  output: unknown;
}): {
  emissions: Array<{ signal: Signal<unknown>; payload: unknown }>;
  problems: string[];
} {
  const list: readonly ProcedureEmission[] = Array.isArray(emits)
    ? (emits as readonly ProcedureEmission[])
    : [emits as ProcedureEmission];
  const emissions: Array<{ signal: Signal<unknown>; payload: unknown }> = [];
  const problems: string[] = [];

  for (const emission of list) {
    const signalRef = "signal" in emission ? emission.signal : emission;
    if (!isFullSignal(signalRef)) {
      problems.push(
        `emits names '${signalRef.id}' without its definition; pass the Signal object created by createSignal.`,
      );
      continue;
    }
    try {
      const payload =
        "signal" in emission
          ? emission.payload({ input, output })
          : signalRef.payloadSchema.parse({
              ...asRecord(input),
              ...asRecord(output),
            });
      emissions.push({ signal: signalRef, payload });
    } catch (error) {
      problems.push(
        `could not build the payload of '${signalRef.id}': ${
          extractErrorMessage(error)
        }`,
      );
    }
  }
  return { emissions, problems };
}

/**
 * Broadcast the signals a procedure declares in `emits`, after its handler has
 * succeeded. Best-effort by platform contract: a problem is logged and never
 * fails the call, because the write is already committed.
 */
export async function emitProcedureSignals({
  emits,
  input,
  output,
  broadcast,
  logger,
}: {
  emits: ProcedureEmission | readonly ProcedureEmission[];
  input: unknown;
  output: unknown;
  broadcast: BroadcastFn | undefined;
  logger: Logger;
}): Promise<void> {
  const { emissions, problems } = resolveProcedureEmissions({
    emits,
    input,
    output,
  });
  for (const problem of problems) {
    logger.error(`Procedure emits: ${problem}`);
  }
  if (emissions.length === 0) return;
  if (!broadcast) {
    logger.warn(
      "Procedure declares emits but this context has no signal service; nothing was broadcast.",
    );
    return;
  }
  for (const { signal, payload } of emissions) {
    try {
      await broadcast({ signal, payload });
    } catch (error) {
      logger.warn(
        `Procedure emits: broadcasting '${signal.id}' failed; the call itself succeeded.`,
        { error },
      );
    }
  }
}
