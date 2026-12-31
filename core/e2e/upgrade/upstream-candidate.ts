/**
 * The outside world of the features that exist only in release candidates: S3
 * storage, an HTTPS service with a private certificate, a web app for browser
 * checks, a speech server, a Backstage catalog, a GoAlert, and a mirror of the
 * speech model downloads. `routes` answers on the port of upstream.ts.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startTestApp } from "@checkstack/healthcheck-browser-backend/src/testing/test-app";
import { startFakeS3 } from "@checkstack/storage-s3-backend/testing";
import { UPSTREAM_HOST } from "./stack";

export const S3 = { bucket: "checkstack-files", accessKeyId: "AKUPGRADE", secretAccessKey: "s3-secret-of-the-candidate" };
export const SPEECH_KEY = "speech-key-of-the-candidate";
export const MIRROR_TOKEN = "mirror-token-of-the-candidate";
export const BACKSTAGE_TOKEN = "backstage-token-of-the-candidate";
export const GOALERT_KEY = "goalert-key-of-the-candidate";
export const FLOW_PASSWORD = "flow-password-of-the-candidate";
export { TEST_APP_PASSWORD } from "@checkstack/healthcheck-browser-backend/src/testing/test-app";

export interface CandidateUpstream {
  s3: { url: string; objects: Map<string, Uint8Array> };
  https: { port: number; certificatePem: string };
  webApp: { url: string };
  /** Requests the mirror answered, to prove downloads go through it. */
  mirrored: string[];
  spoken: string[];
  /** Answer 503 on this path (/ledger, /billing) until it is set up again. */
  setDown(args: { path: string; down: boolean }): void;
  /** The Backstage catalog, so a test can change it after the upgrade. */
  catalog: { items: unknown[] };
  /** Undefined when the request is for somebody else. */
  routes(args: { request: Request; url: URL }): Promise<Response | undefined>;
  close(): Promise<void>;
}

async function selfSigned(): Promise<{ key: string; cert: string }> {
  const directory = await mkdtemp(path.join(tmpdir(), "upgrade-tls-"));
  try {
    const key = path.join(directory, "key.pem");
    const cert = path.join(directory, "cert.pem");
    const proc = Bun.spawn(
      [
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650",
        "-subj", `/CN=${UPSTREAM_HOST}`, "-addext", `subjectAltName=DNS:${UPSTREAM_HOST}`,
        "-keyout", key, "-out", cert,
      ],
      { stdout: "ignore", stderr: "pipe" },
    );
    if ((await proc.exited) !== 0) throw new Error(`openssl failed: ${await new Response(proc.stderr).text()}`);
    return { key: await readFile(key, "utf8"), cert: await readFile(cert, "utf8") };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** One second of silence as a 16 kHz mono WAV: what the speech server says. */
function silentWav(): Uint8Array<ArrayBuffer> {
  const samples = 16_000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  return new Uint8Array(wav);
}

const entity = ({ kind = "Component", name, annotations, spec }: {
  kind?: string;
  name: string;
  annotations?: Record<string, string>;
  spec?: Record<string, unknown>;
}): unknown => ({
  apiVersion: "backstage.io/v1alpha1",
  kind,
  metadata: { name, namespace: "default", title: name, ...(annotations ? { annotations } : {}) },
  spec: spec ?? { type: "service", owner: "group:default/ledger", lifecycle: "production" },
});

const bearer = ({ request, token }: { request: Request; token: string }): boolean => request.headers.get("authorization") === `Bearer ${token}`;
const denied = (): Response => Response.json({ error: "unauthorized" }, { status: 401 });

/** Model files the mirror fetched, shared by the outside worlds of all lanes. */
const files = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();

export async function startCandidateUpstream({ bind }: { bind: string }): Promise<CandidateUpstream> {
  const s3 = startFakeS3({ bucket: S3.bucket, hostname: bind, credentials: S3 });
  const { key, cert } = await selfSigned();
  const secure = Bun.serve({ port: 0, hostname: bind, tls: { key, cert }, fetch: () => Response.json({ status: "up" }) });
  const webApp = startTestApp({ hostname: bind });
  const mirrored: string[] = [];
  const spoken: string[] = [];
  const catalog = {
    items: [
      entity({ name: "ledger-api", annotations: { "checkstack.dev/import": "true" } }),
      entity({ kind: "Group", name: "ledger", spec: { type: "team", children: [] } }),
      entity({ kind: "User", name: "rita", spec: { memberOf: ["ledger"] } }),
    ],
  };
  const downPaths = new Set<string>();

  return {
    s3: { url: `http://${UPSTREAM_HOST}:${new URL(s3.url).port}`, objects: s3.objects },
    https: { port: secure.port ?? 0, certificatePem: cert },
    webApp: { url: `http://${UPSTREAM_HOST}:${webApp.port}` },
    mirrored,
    spoken,
    catalog,
    setDown: ({ path, down }) => {
      if (down) downPaths.add(path);
      else downPaths.delete(path);
    },
    routes: async ({ request, url }) => {
      if (url.pathname === "/ledger" || url.pathname === "/billing") {
        return downPaths.has(url.pathname) ? new Response("down", { status: 503 }) : Response.json({ status: "up" });
      }
      // --- The steps of a multi-step HTTP check -------------------------------
      if (url.pathname === "/flow/login") {
        const body = await request.text();
        if (!body.includes(FLOW_PASSWORD)) return denied();
        return Response.json({ token: "flow-session" }, { headers: { "set-cookie": "sid=abc; Path=/" } });
      }
      if (url.pathname === "/flow/orders") {
        return bearer({ request, token: "flow-session" }) && request.headers.get("cookie")?.includes("sid=abc")
          ? Response.json({ orders: [1, 2, 3] })
          : denied();
      }
      // --- Speech server ---------------------------------------------------------
      if (url.pathname === "/speech/v1/audio/speech") {
        if (!bearer({ request, token: SPEECH_KEY })) return denied();
        spoken.push(await request.text());
        return new Response(silentWav(), { headers: { "content-type": "audio/wav" } });
      }
      if (url.pathname === "/speech/v1/audio/transcriptions") {
        return bearer({ request, token: SPEECH_KEY }) ? Response.json({ text: "Press one to acknowledge" }) : denied();
      }
      // --- Backstage ----------------------------------------------------------------
      if (url.pathname === "/backstage/api/catalog/entities") {
        return bearer({ request, token: BACKSTAGE_TOKEN }) ? Response.json(catalog.items) : denied();
      }
      // --- GoAlert --------------------------------------------------------------------
      if (url.pathname === "/goalert/api/graphql") {
        if (!bearer({ request, token: GOALERT_KEY })) return denied();
        const query = await request.text();
        if (query.includes("shifts")) {
          const hour = 3_600_000;
          return Response.json({
            data: {
              schedules: { nodes: [{ id: "ga-1", name: "GoAlert primary" }], pageInfo: { hasNextPage: false, endCursor: null } },
              schedule: {
                shifts: [
                  {
                    start: new Date(Date.now() - hour).toISOString(),
                    end: new Date(Date.now() + 48 * hour).toISOString(),
                    truncated: false,
                    user: { id: "ga-user", name: "Gwen GoAlert", email: null },
                  },
                ],
              },
            },
          });
        }
        return Response.json({
          data: { schedules: { nodes: [{ id: "ga-1", name: "GoAlert primary" }], pageInfo: { hasNextPage: false, endCursor: null } } },
        });
      }
      // --- Mirror of the speech models (their URLs name an immutable revision) --------
      if (url.pathname.startsWith("/mirror/")) {
        if (!bearer({ request, token: MIRROR_TOKEN })) return denied();
        const file = url.pathname.slice("/mirror/".length);
        mirrored.push(file);
        const loading = files.get(file) ?? (async () => {
          const response = await fetch(`https://huggingface.co/${file}`);
          if (!response.ok) throw new Error(`huggingface.co/${file}: ${response.status}`);
          return new Uint8Array(await response.arrayBuffer());
        })();
        files.set(file, loading);
        try {
          return new Response(await loading);
        } catch (error) {
          files.delete(file);
          return new Response(String(error), { status: 502 });
        }
      }
      return;
    },
    close: async () => {
      s3.stop();
      webApp.stop();
      await secure.stop(true);
    },
  };
}
