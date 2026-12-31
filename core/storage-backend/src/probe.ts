import { randomBytes } from "node:crypto";
import { egressErrorText, extractErrorMessage } from "@checkstack/common";
import {
  bytesToStream,
  sha256Hex,
  streamToBytes,
  type RegisteredStorageAdapter,
  type StorageBackend,
} from "@checkstack/storage-backend-api";
import type { ProbeResult, ProbeStep } from "@checkstack/storage-common";

/** The namespace the connection test writes to (never a feature's). */
export const PROBE_NAMESPACE = "storage-probe";
const PROBE_BYTES = 4 * 1024;

type StepName = ProbeStep["name"];

/** What did not work, in the words of the person who runs the test. */
const FAILED_STEP: Record<StepName, string> = {
  connect: "Could not connect",
  write: "Could not write a file",
  read: "Could not read the file back",
  verify: "The file came back changed",
  delete: "Could not delete the file",
  visibility: "Could not leave a mark for the other servers",
};

async function timed<T>({
  name,
  steps,
  run,
}: {
  name: StepName;
  steps: ProbeStep[];
  run: () => Promise<T>;
}): Promise<T | undefined> {
  const started = performance.now();
  try {
    const value = await run();
    steps.push({
      name,
      ok: true,
      durationMs: Math.round(performance.now() - started),
    });
    return value;
  } catch (error) {
    steps.push({
      name,
      ok: false,
      durationMs: Math.round(performance.now() - started),
      message: extractErrorMessage(error).slice(0, 900),
    });
    return undefined;
  }
}

/**
 * The connection test: build a client, write a probe object, read it back,
 * compare the bytes, delete it, and (for an adapter that needs it) write and
 * read the pod-visibility marker. Each step reports its own result and time, so
 * the page can say exactly which step failed ("write: AccessDenied").
 */
export async function probeAdapter({
  adapter,
  config,
  podId,
}: {
  adapter: RegisteredStorageAdapter;
  /** Read inside the connect step, so a missing secret is reported as its failure. */
  config: () => Promise<unknown>;
  podId: string;
}): Promise<ProbeResult> {
  const started = performance.now();
  const result = await runProbeSteps({ adapter, config, podId });
  return { ...result, durationMs: Math.round(performance.now() - started) };
}

async function runProbeSteps({
  adapter,
  config,
  podId,
}: {
  adapter: RegisteredStorageAdapter;
  config: () => Promise<unknown>;
  podId: string;
}): Promise<ProbeResult> {
  const steps: ProbeStep[] = [];
  const backend = await timed<StorageBackend>({
    name: "connect",
    steps,
    run: async () => adapter.connect({ config: await config() }),
  });
  if (!backend) return summarize({ steps });
  try {
    return await probeConnected({ backend, steps, podId });
  } finally {
    // A probe connection is never pooled (it may carry unsaved settings).
    await Promise.resolve(backend.close?.()).catch(() => {});
  }
}

async function probeConnected({
  backend,
  steps,
  podId,
}: {
  backend: StorageBackend;
  steps: ProbeStep[];
  podId: string;
}): Promise<ProbeResult> {
  const bytes = new Uint8Array(randomBytes(PROBE_BYTES));
  const sha256 = sha256Hex({ bytes });
  const location = { namespace: PROBE_NAMESPACE, sha256 };

  const written = await timed({
    name: "write",
    steps,
    run: () =>
      backend.put({
        ...location,
        size: bytes.byteLength,
        contentType: "application/octet-stream",
        body: bytesToStream({ bytes }),
      }),
  });
  if (steps.at(-1)?.ok !== true) return summarize({ steps });
  void written;

  const read = await timed({
    name: "read",
    steps,
    run: async () => {
      const result = await backend.get(location);
      if (!result)
        throw new Error(
          "The test file was written but cannot be read back.",
        );
      return streamToBytes({
        stream: result.stream,
        maxBytes: PROBE_BYTES * 2,
      });
    },
  });
  if (read) {
    await timed({
      name: "verify",
      steps,
      run: async () => {
        if (sha256Hex({ bytes: read }) !== sha256) {
          throw new Error("The file that was read back differs from the one that was written.");
        }
      },
    });
  }

  await timed({ name: "delete", steps, run: () => backend.delete(location) });

  const markers = backend.markers;
  if (markers) {
    await timed({
      name: "visibility",
      steps,
      run: async () => {
        await markers.write({ podId });
        const seen = await markers.list();
        if (!seen.some((marker) => marker.podId === podId)) {
          throw new Error(
            "The mark of this server was written but cannot be found again.",
          );
        }
      },
    });
  }
  return summarize({ steps });
}

/**
 * The steps carry the raw error until here: people read a sentence, the raw
 * text stays under `details`.
 */
function summarize({ steps: raw }: { steps: ProbeStep[] }): ProbeResult {
  const failed = raw.find((step) => !step.ok);
  const steps = raw.map((step) =>
    step.message ? { ...step, message: egressErrorText({ error: step.message }) } : step,
  );
  const reason = failed?.message && egressErrorText({ error: failed.message });
  return failed
    ? {
        ok: false,
        message: `${FAILED_STEP[failed.name]}${reason ? `: ${reason}` : "."}`,
        ...(failed.message
          ? { details: `${failed.name}: ${failed.message}` }
          : {}),
        steps,
      }
    : {
        ok: true,
        message: "Wrote, read back, compared and deleted a test file.",
        steps,
      };
}
