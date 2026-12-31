import { extractErrorMessage } from "@checkstack/common";
import {
  ANSWER,
  createFrameDecoder,
  encodeFrame,
  openPayload,
  REQUEST,
} from "./protocol";

/** The running program, as much of it as is used. A test seam; Bun's in production. */
export interface ChildPipe {
  write(bytes: Uint8Array): void;
  stdout: ReadableStream<Uint8Array>;
  exited: Promise<number>;
  kill(): void;
}

export type SpawnProgram = (args: {
  command: string;
  args: string[];
}) => ChildPipe;

export const bunSpawnProgram: SpawnProgram = ({ command, args }) => {
  const child = Bun.spawn([command, ...args], {
    stdin: "pipe",
    stdout: "pipe",
    // Messages of the program end up in the server's log stream.
    stderr: "inherit",
    env: {},
  });
  return {
    write: (bytes) => {
      child.stdin.write(bytes);
      void child.stdin.flush();
    },
    stdout: child.stdout,
    exited: child.exited,
    kill: () => child.kill("SIGKILL"),
  };
};

/** How long a pack may take to load. */
export const READY_TIMEOUT_MS = 20_000;
/** Recognitions at once in one process (the program's own limit). */
export const MAX_SESSIONS_PER_PROCESS = 8;
/** Audio is sent in frames of at most this size. */
const AUDIO_FRAME_BYTES = 64 * 1024;

export interface ProcessSession {
  audio(args: { pcm16k: Uint8Array }): void;
  /** The `result` payload. Rejects when the program failed. */
  finish(): Promise<string>;
  abort(): void;
}

export interface PackProcess {
  /** Resolves with the model's language codes once it is loaded. */
  ready: Promise<string[]>;
  readonly alive: boolean;
  readonly sessions: number;
  open(args: {
    live: boolean;
    language: string;
    hints: string;
    onEvents?: (args: { json: string }) => void;
  }): ProcessSession;
  stop(): void;
}

/** One warm process with one pack loaded. */
export function startPackProcess({
  command,
  modelPath,
  vadPath,
  spawn = bunSpawnProgram,
  readyTimeoutMs = READY_TIMEOUT_MS,
  onIdle,
}: {
  command: string;
  modelPath: string;
  vadPath: string;
  spawn?: SpawnProgram;
  readyTimeoutMs?: number;
  /** Called whenever the last session ended. */
  onIdle?: () => void;
}): PackProcess {
  const child = spawn({ command, args: [modelPath, vadPath] });
  const sessions = new Map<
    number,
    {
      onEvents: ((args: { json: string }) => void) | undefined;
      settle: (outcome: { json: string } | { error: string }) => void;
    }
  >();
  let alive = true;
  let nextId = 1;
  const ready = Promise.withResolvers<string[]>();
  // A crash before anybody waits is not an unhandled rejection.
  ready.promise.catch(() => {});
  const decoder = new TextDecoder();

  const die = (reason: string) => {
    if (!alive) return;
    alive = false;
    clearTimeout(readyTimer);
    child.kill();
    ready.reject(new Error(reason));
    const open = [...sessions.values()];
    sessions.clear();
    for (const session of open) session.settle({ error: reason });
  };

  const readyTimer = setTimeout(
    () => die("The speech program did not load the language pack in time."),
    readyTimeoutMs,
  );
  readyTimer.unref?.();

  const end = (
    id: number,
    outcome: { json: string } | { error: string },
  ) => {
    const session = sessions.get(id);
    if (!session) return;
    sessions.delete(id);
    session.settle(outcome);
    if (sessions.size === 0) onIdle?.();
  };

  void (async () => {
    const frames = createFrameDecoder();
    try {
      for await (const bytes of child.stdout) {
        for (const frame of frames.push({ bytes })) {
          const text = decoder.decode(frame.payload);
          switch (frame.type) {
            case ANSWER.ready: {
              clearTimeout(readyTimer);
              ready.resolve(text.split(",").filter((code) => code !== ""));
              break;
            }
            case ANSWER.events: {
              sessions.get(frame.session)?.onEvents?.({ json: text });
              break;
            }
            case ANSWER.result: {
              end(frame.session, { json: text });
              break;
            }
            case ANSWER.error: {
              end(frame.session, { error: text });
              break;
            }
          }
        }
      }
      die("The speech program stopped.");
    } catch (error) {
      die(extractErrorMessage(error));
    }
  })();
  void child.exited.then((code) => die(`The speech program stopped (${code}).`));

  const send = (bytes: Uint8Array) => {
    if (!alive) throw new Error("The speech program stopped.");
    try {
      child.write(bytes);
    } catch {
      die("The speech program stopped.");
      throw new Error("The speech program stopped.");
    }
  };

  return {
    ready: ready.promise,
    get alive() {
      return alive;
    },
    get sessions() {
      return sessions.size;
    },
    open({ live, language, hints, onEvents }) {
      if (sessions.size >= MAX_SESSIONS_PER_PROCESS) {
        throw new Error("Speech recognition is busy.");
      }
      const id = nextId++;
      const done = Promise.withResolvers<string>();
      done.promise.catch(() => {});
      sessions.set(id, {
        onEvents,
        settle: (outcome) =>
          "json" in outcome
            ? done.resolve(outcome.json)
            : done.reject(new Error(outcome.error)),
      });
      send(
        encodeFrame({
          type: REQUEST.open,
          session: id,
          payload: openPayload({ live, language, hints }),
        }),
      );
      let finishing = false;
      return {
        audio({ pcm16k }) {
          if (finishing) return;
          // Already failed: `finish` reports why.
          if (!sessions.has(id)) {
            throw new Error("The recognition ended unexpectedly.");
          }
          for (let at = 0; at < pcm16k.length; at += AUDIO_FRAME_BYTES) {
            send(
              encodeFrame({
                type: REQUEST.audio,
                session: id,
                payload: pcm16k.subarray(at, at + AUDIO_FRAME_BYTES),
              }),
            );
          }
        },
        async finish() {
          if (!finishing && sessions.has(id)) {
            finishing = true;
            send(encodeFrame({ type: REQUEST.finish, session: id }));
          }
          return done.promise;
        },
        abort() {
          if (!sessions.has(id)) return;
          if (alive) {
            try {
              send(encodeFrame({ type: REQUEST.abort, session: id }));
            } catch {
              return;
            }
          }
          end(id, { error: "aborted" });
        },
      };
    },
    stop: () => die("The speech program was stopped."),
  };
}

/** A process without recognitions is stopped after this long. */
export const IDLE_UNLOAD_MS = 15 * 60_000;
/** Packs loaded at once; each takes about 100 MB. */
export const MAX_LOADED_PACKS = 6;

export interface PackPool {
  /** The warm process of this pack, started when needed (also after a crash). */
  get(args: { modelPath: string; vadPath: string }): PackProcess;
  stopAll(): void;
  readonly size: number;
}

/** One warm process per pack. */
export function createPackPool({
  command,
  spawn,
  idleMs = IDLE_UNLOAD_MS,
  maxPacks = MAX_LOADED_PACKS,
}: {
  command: () => string | undefined;
  spawn?: SpawnProgram;
  idleMs?: number;
  maxPacks?: number;
}): PackPool {
  const loaded = new Map<
    string,
    { process: PackProcess; timer: ReturnType<typeof setTimeout> | undefined }
  >();

  const unload = (modelPath: string) => {
    const entry = loaded.get(modelPath);
    if (!entry) return;
    clearTimeout(entry.timer);
    loaded.delete(modelPath);
    entry.process.stop();
  };

  const arm = (modelPath: string) => {
    const entry = loaded.get(modelPath);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (entry.process.sessions === 0) unload(modelPath);
    }, idleMs);
    entry.timer.unref?.();
  };

  return {
    get({ modelPath, vadPath }) {
      let entry = loaded.get(modelPath);
      if (entry && !entry.process.alive) {
        unload(modelPath);
        entry = undefined;
      }
      if (entry) {
        // Most recently used last.
        loaded.delete(modelPath);
        loaded.set(modelPath, entry);
      } else {
        const found = command();
        if (!found) throw new Error("The speech program was not found.");
        for (const [other, candidate] of loaded) {
          if (loaded.size < maxPacks) break;
          if (candidate.process.sessions === 0) unload(other);
        }
        if (loaded.size >= maxPacks) {
          throw new Error("Speech recognition is busy.");
        }
        entry = {
          process: startPackProcess({
            command: found,
            modelPath,
            vadPath,
            spawn,
            onIdle: () => arm(modelPath),
          }),
          timer: undefined,
        };
        loaded.set(modelPath, entry);
      }
      arm(modelPath);
      return entry.process;
    },
    stopAll() {
      // Deleting the entry just visited is safe while iterating a Map.
      for (const modelPath of loaded.keys()) unload(modelPath);
    },
    get size() {
      return loaded.size;
    },
  };
}
