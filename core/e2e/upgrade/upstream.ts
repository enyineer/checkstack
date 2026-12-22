/**
 * The outside world of the upgrade test, on one host port: a web service the
 * health checks probe, a webhook receiver, a Prometheus endpoint, and a GitHub
 * API stand-in that serves one repository of manifests. The manifests are the
 * customer's: they were written for the OLD release and are never changed by
 * the upgrade.
 */
import path from "node:path";
import { UPSTREAM_HOST } from "./stack";
import { startCandidateUpstream, type CandidateUpstream } from "./upstream-candidate";

const BIND = process.platform === "linux" ? "0.0.0.0" : "127.0.0.1";

export interface Upstream {
  port: number;
  /** The address a container uses. */
  url: string;
  webhooks: { path: string; body: string }[];
  /** What the features that exist only in release candidates talk to. */
  candidate: CandidateUpstream;
  /** Answer 503 on /flaky while set. */
  setFlakyDown(args: { down: boolean }): void;
  close(): Promise<void>;
}

const MANIFEST_DIR = path.join(import.meta.dir, "manifests-0.149");

export async function startUpstream(): Promise<Upstream> {
  const webhooks: Upstream["webhooks"] = [];
  const candidate = await startCandidateUpstream({ bind: BIND });
  let flakyDown = false;
  const manifests = new Map<string, string>();
  for await (const file of new Bun.Glob("*.yaml").scan(MANIFEST_DIR)) {
    manifests.set(`.checkstack/${file}`, await Bun.file(path.join(MANIFEST_DIR, file)).text());
  }

  const server: ReturnType<typeof Bun.serve> = Bun.serve({
    port: 0,
    hostname: BIND,
    fetch: async (request): Promise<Response> => {
      const url = new URL(request.url);
      const base = `http://${UPSTREAM_HOST}:${server.port}`;
      if (url.pathname === "/ok") {
        return Response.json({ status: "up", version: "1.2.3", queue: { depth: 3 } });
      }
      if (url.pathname === "/fail") return new Response("broken", { status: 500 });
      if (url.pathname === "/flaky") {
        return flakyDown ? new Response("down", { status: 503 }) : Response.json({ status: "up" });
      }
      if (url.pathname === "/metrics") {
        return new Response(
          "# TYPE upgrade_requests_total counter\nupgrade_requests_total{route=\"/pay\"} 42\n# TYPE upgrade_queue_depth gauge\nupgrade_queue_depth 7\n",
          { headers: { "content-type": "text/plain; version=0.0.4" } },
        );
      }
      if (url.pathname.startsWith("/hook/")) {
        webhooks.push({ path: url.pathname, body: await request.text() });
        return Response.json({ ok: true });
      }
      // GitHub REST API stand-in: one repository `acme/infra`.
      if (url.pathname.startsWith("/gh/repos/acme/infra/contents/")) {
        const file = decodeURIComponent(url.pathname.slice("/gh/repos/acme/infra/contents/".length));
        const content = manifests.get(file);
        if (content === undefined) return Response.json({ message: "Not Found" }, { status: 404 });
        return Response.json({
          content: Buffer.from(content.replaceAll("__UPSTREAM__", base)).toString("base64"),
          encoding: "base64",
          sha: "0".repeat(40),
        });
      }
      if (url.pathname.startsWith("/gh/repos/acme/infra/git/trees/")) {
        return Response.json({
          sha: "1".repeat(40),
          truncated: false,
          tree: [...manifests.keys()].map((file) => ({ path: file, type: "blob", mode: "100644", sha: "2".repeat(40) })),
        });
      }
      if (url.pathname.startsWith("/gh/repos/acme/infra")) {
        return Response.json({ full_name: "acme/infra", default_branch: "main" });
      }
      return (await candidate.routes({ request, url })) ?? new Response("Not Found", { status: 404 });
    },
  });

  return {
    port: server.port ?? 0,
    url: `http://${UPSTREAM_HOST}:${server.port}`,
    webhooks,
    candidate,
    setFlakyDown: ({ down }) => {
      flakyDown = down;
    },
    close: async () => {
      await server.stop(true);
      await candidate.close();
    },
  };
}
