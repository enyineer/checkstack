/**
 * Requests to the backend wait while it (re)starts.
 *
 * Every save restarts the backend, and the first start takes a while. Without a
 * gate the browser would get a proxy error for each request in between and show
 * it as a failed page. When the backend is DOWN (it stopped with an error),
 * requests are answered at once with what to do, and the browser shows Vite's
 * error overlay until the next save brings it back.
 */
import type { Plugin, ViteDevServer } from "vite";

export type BackendState = "starting" | "ready" | "down";

/** The backend's state, shared by the lifecycle (which sets it) and the shell. */
export interface BackendStatus {
  get(): BackendState;
  set(state: BackendState): void;
  onChange(
    listener: (change: { from: BackendState; to: BackendState }) => void,
  ): () => void;
  /** Resolves when the backend is no longer starting, or after `timeoutMs`. */
  settled(args: { timeoutMs: number }): Promise<BackendState>;
}

export function createBackendStatus(): BackendStatus {
  let state: BackendState = "starting";
  const listeners = new Set<
    (change: { from: BackendState; to: BackendState }) => void
  >();
  const status: BackendStatus = {
    get: () => state,
    set: (to) => {
      if (to === state) return;
      const from = state;
      state = to;
      for (const listener of [...listeners]) listener({ from, to });
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    settled: ({ timeoutMs }) =>
      new Promise((resolve) => {
        if (state !== "starting") {
          resolve(state);
          return;
        }
        const finish = () => {
          clearTimeout(timer);
          stop();
          resolve(state);
        };
        const timer = setTimeout(finish, timeoutMs);
        const stop = status.onChange(({ to }) => {
          if (to !== "starting") finish();
        });
      }),
  };
  return status;
}

/** The backend's paths the browser calls (not its probes under `/.checkstack`). */
export function isBackendRequest({ url }: { url: string }): boolean {
  return /^\/(?:api|rest|assets\/plugins)\//.test(url);
}

const DOWN_MESSAGE =
  "The backend stopped because of an error, which is in the terminal. Fix it and save: the backend starts again by itself.";

/** How long a request waits for a starting backend before it is tried anyway. */
const START_TIMEOUT_MS = 120_000;

function showDown({ server }: { server: ViteDevServer }): void {
  server.ws.send({
    type: "error",
    err: { message: DOWN_MESSAGE, stack: "", plugin: "checkstack-dev" },
  });
}

export function createBackendGatePlugin({
  status,
  timeoutMs = START_TIMEOUT_MS,
}: {
  status: BackendStatus;
  timeoutMs?: number;
}): Plugin {
  return {
    name: "checkstack-dev-backend-gate",
    configureServer(server) {
      let wasDown = false;
      status.onChange(({ to }) => {
        if (to === "down") {
          wasDown = true;
          showDown({ server });
        } else if (to === "ready" && wasDown) {
          wasDown = false;
          // Clears the overlay and every request that failed meanwhile.
          server.ws.send({ type: "full-reload" });
        }
      });
      // A page opened while the backend is down never saw the message.
      server.ws.on("connection", () => {
        if (status.get() === "down") showDown({ server });
      });
      server.middlewares.use((req, res, next) => {
        if (!isBackendRequest({ url: req.url ?? "" })) return next();
        void status.settled({ timeoutMs }).then((state) => {
          if (state !== "down") return next();
          res.statusCode = 503;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ message: DOWN_MESSAGE }));
        });
      });
    },
  };
}
