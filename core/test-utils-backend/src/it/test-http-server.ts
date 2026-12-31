export interface ReceivedRequest {
  method: string;
  url: string;
  path: string;
  headers: Record<string, string>;
  /** Raw body text (empty for bodiless requests). */
  body: string;
  /** Body parsed as JSON, or `undefined` when it is not JSON. */
  json: unknown;
}

export interface TestHttpServer {
  /** `http://127.0.0.1:<port>` (or https when TLS material was given). */
  url: string;
  port: number;
  /** Every request received so far, oldest first. */
  requests: ReceivedRequest[];
  /** Forget the recorded requests. */
  clear(): void;
  /** Replace the handler (e.g. between phases of one test). */
  setHandler(handler: TestHttpHandler): void;
  stop(): Promise<void>;
}

export type TestHttpHandler = (request: Request) => Response | Promise<Response>;

function parseJson(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Start an in-process HTTP server on a free port that logs every request.
 * Use it for webhook / HTTP-health-check tests. `handler` defaults to `200 ok`.
 * Pass `tls` (from `selfSignedTls()`) to serve HTTPS.
 */
export function startTestHttpServer({
  handler = () => new Response("ok"),
  tls,
}: {
  handler?: TestHttpHandler;
  tls?: { key: string; cert: string };
} = {}): TestHttpServer {
  const requests: ReceivedRequest[] = [];
  let current = handler;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    tls,
    async fetch(request) {
      const body = await request.clone().text();
      const url = new URL(request.url);
      requests.push({
        method: request.method,
        url: request.url,
        path: url.pathname + url.search,
        headers: Object.fromEntries(request.headers.entries()),
        body,
        json: parseJson(body),
      });
      return current(request);
    },
  });
  const port = server.port ?? 0;
  return {
    url: `${tls ? "https" : "http"}://127.0.0.1:${port}`,
    port,
    requests,
    clear: () => {
      requests.length = 0;
    },
    setHandler: (next) => {
      current = next;
    },
    stop: async () => {
      await server.stop(true);
    },
  };
}
