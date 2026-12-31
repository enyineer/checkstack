/**
 * A small HTTP service the QA instance really probes: every path answers with
 * the status, body and delay set for it. Check runs, "Test now" results and the
 * problems they open therefore come from the product's own code.
 */

export const FIXTURE_PORT = Number(process.env.SHOTS_FIXTURE_PORT ?? 3230);
/** `*.localhost` resolves to loopback without DNS, and reads like a real host. */
export const FIXTURE_URL = `http://orders.acme.localhost:${FIXTURE_PORT}`;

export interface FixtureAnswer {
  status: number;
  body?: unknown;
  delayMs?: number;
}

export interface Fixture extends Disposable {
  set(answers: Record<string, FixtureAnswer>): void;
  /** Close the port: requests are refused until {@link Fixture.start}. */
  stop(): void;
  start(): void;
}

/** Start the service on loopback. Unknown paths answer 200 `{ "ok": true }`. */
export function startFixture({ answers = {} }: { answers?: Record<string, FixtureAnswer> } = {}): Fixture {
  const current = new Map(Object.entries(answers));
  const serve = () =>
    Bun.serve({
      port: FIXTURE_PORT,
      hostname: "127.0.0.1",
      fetch: async (request) => {
        const answer = current.get(new URL(request.url).pathname) ?? { status: 200 };
        if (answer.delayMs) await Bun.sleep(answer.delayMs);
        return Response.json(answer.body ?? { ok: answer.status < 400 }, { status: answer.status });
      },
    });
  let server: ReturnType<typeof serve> | undefined = serve();
  const stop = (): void => {
    void server?.stop(true);
    server = undefined;
  };
  return {
    set: (next) => {
      for (const [path, answer] of Object.entries(next)) current.set(path, answer);
    },
    stop,
    start: () => {
      server ??= serve();
    },
    [Symbol.dispose]: stop,
  };
}
