/**
 * Integration test (real Postgres + a real HTTP server): the init-container
 * prefetch runs the app's reconciler with the app's settings.
 *
 * - the install list comes from `speech_installs` (a whisper model, a variant);
 * - the download goes through the MIRROR RULE stored in the `outbound-proxy`
 *   settings row (the pinned upstream host does not exist);
 * - the file is stored in the shared `voice-speech` namespace of the platform's
 *   storage (a local folder here), so a SECOND pod, with the mirror gone and no
 *   internet at all, installs from storage.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { encrypt } from "@checkstack/backend-api/host";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

import {
  dropTestDatabase,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { storageSchema } from "@checkstack/storage-backend";
import {
  currentSpeechPlatform,
  type SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";
import {
  desiredFromInstalls,
  pinsOf,
  runPrefetch,
  voiceSchema,
} from "@checkstack/voice-backend/library";
import { openPrefetchRuntime } from "./runtime";

const here = dirname(fileURLToPath(import.meta.url));
const voiceMigrations = resolve(here, "..", "..", "voice-backend", "drizzle");
const storageMigrations = resolve(
  here,
  "..",
  "..",
  "storage-backend",
  "drizzle",
);

const MODEL = new TextEncoder().encode("a pinned whisper model ".repeat(200));
const SHA = createHash("sha256").update(MODEL).digest("hex");
const UPSTREAM = "https://models.upstream.invalid/whisper/ggml-base.en.bin";

const entry: SpeechLibraryEntry = {
  meta: {
    id: "whisper-cpp",
    label: "whisper.cpp",
    kind: "stt",
    setup: "install",
    summary: "s",
    requirements: {
      cpuCores: 1,
      ramMb: 1,
      diskMb: 1,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency: "l",
    languages: { kind: "tags", tags: ["en"] },
    cost: "Free",
    privacy: "p",
    pros: [],
    cons: [],
    licenses: [{ spdx: "MIT", scope: "x" }],
    installOnRequest: true,
  },
  artifacts: [
    {
      id: "whisper-base.en",
      kind: "file",
      fileName: "ggml-base.en.bin",
      license: { spdx: "MIT" },
      sources: {
        "linux-x64": { url: UPSTREAM, sha256: SHA, size: MODEL.byteLength },
        "linux-arm64": { url: UPSTREAM, sha256: SHA, size: MODEL.byteLength },
        // So the suite also runs on a developer's Mac.
        "darwin-x64": { url: UPSTREAM, sha256: SHA, size: MODEL.byteLength },
        "darwin-arm64": { url: UPSTREAM, sha256: SHA, size: MODEL.byteLength },
      },
    },
  ],
  variants: [
    {
      artifactId: "whisper-base.en",
      label: "base",
      description: "",
      minCpuCores: 1,
    },
  ],
};

describe.skipIf(!isIntegrationEnabled())(
  "speech prefetch on real Postgres",
  () => {
    const baseConnectionString =
      process.env.CHECKSTACK_IT_PG_URL ??
      "postgres://checkstack:checkstack@localhost:5432/checkstack";
    // The command reads `public.plugin_configs` and the `plugin_voice` /
    // `plugin_storage` schemas of the database it is pointed at, exactly as
    // named in the app. Those names are fixed, so this suite owns a DATABASE of
    // its own: creating `public.plugin_configs` in the shared integration
    // database (and leaving it behind) made the core migrations of a later
    // file (the scaffold dev servers) fail with `relation "plugin_configs"
    // already exists`.
    const databaseName = `it_prefetch_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const connectionString = (() => {
      const url = new URL(baseConnectionString);
      url.pathname = `/${databaseName}`;
      return url.toString();
    })();
    /** A connection on the BASE database: CREATE / DROP DATABASE run through it. */
    let base: Pool;
    let voiceDb: TestDb<typeof voiceSchema>;
    let storageDb: TestDb<typeof storageSchema>;
    let admin: Pool;
    let mirror: ReturnType<typeof Bun.serve> | undefined;
    let storageDir: string;
    const requests: string[] = [];
    const dirs: string[] = [];

    const putConfig = async ({
      pluginId,
      configId,
      data,
      version = 1,
    }: {
      pluginId: string;
      configId: string;
      data: unknown;
      version?: number;
    }) => {
      await admin.query(
        `INSERT INTO public.plugin_configs (plugin_id, config_id, data) VALUES ($1, $2, $3)
       ON CONFLICT (plugin_id, config_id) DO UPDATE SET data = EXCLUDED.data`,
        [pluginId, configId, JSON.stringify({ version, pluginId, data })],
      );
    };

    beforeAll(async () => {
      base = new Pool({ connectionString: baseConnectionString, max: 1 });
      await base.query(`CREATE DATABASE "${databaseName}"`);
      admin = new Pool({ connectionString, max: 2 });
      await admin.query(`CREATE TABLE IF NOT EXISTS public.plugin_configs (
      plugin_id text NOT NULL, config_id text NOT NULL, data jsonb NOT NULL, updated_at timestamp NOT NULL DEFAULT now(),
      PRIMARY KEY (plugin_id, config_id))`);
      // The plugin schemas the command opens, exactly as named in the app.
      voiceDb = await withTestDb({
        schema: voiceSchema,
        migrationsFolder: voiceMigrations,
        schemaName: "plugin_voice",
        connectionString,
      });
      storageDb = await withTestDb({
        schema: storageSchema,
        migrationsFolder: storageMigrations,
        schemaName: "plugin_storage",
        connectionString,
      });
      storageDir = await mkdtemp(join(tmpdir(), "prefetch-storage-"));
      mirror = Bun.serve({
        port: 0,
        fetch: (request) => {
          requests.push(new URL(request.url).pathname);
          return new Response(MODEL as BodyInit);
        },
      });
      // The settings the admin saved in the app: a mirror rule for the (unreachable) upstream host.
      await putConfig({
        pluginId: "outbound-proxy",
        configId: "outbound-proxy",
        version: 2,
        data: {
          trustedCertificates: [],
          allowDirectFallback: false,
          mirrorRules: [
            {
              id: "m1",
              name: "Internal",
              enabled: true,
              match: "https://models.upstream.invalid/whisper",
              replaceWith: `http://127.0.0.1:${mirror.port}/mirror`,
              credentialsScheme: "basic",
            },
          ],
        },
      });
      // Large-file storage: a local folder, as the admin configured it on the Storage page.
      // Saved under the BARE adapter id (`local`), as before ids were qualified: the init container
      // can run before the upgraded app renames these rows, and must still find the folder.
      await putConfig({
        pluginId: "storage",
        configId: "selection",
        data: { small: null, large: "local" },
      });
      await putConfig({
        pluginId: "storage",
        configId: "adapter.local",
        data: { directory: storageDir },
      });
      const row = {
        entryId: "whisper-cpp",
        pins: pinsOf({ entry, variantId: "whisper-base.en" }),
        settings: null,
        installedBy: "admin",
        licenseAcknowledgedBy: null,
        licenseAcknowledgedAt: null,
      };
      await voiceDb.db.insert(voiceSchema.speechInstalls).values(row);
    });

    afterAll(async () => {
      mirror?.stop(true);
      await voiceDb?.dispose();
      await storageDb?.dispose();
      await admin?.end();
      // Everything the suite created lives in its own database: drop it whole.
      if (base) await dropTestDatabase({ pool: base, name: databaseName });
      await base?.end();
      await Promise.all(
        [storageDir, ...dirs].map((dir) =>
          rm(dir, { recursive: true, force: true }),
        ),
      );
    });

    async function prefetchOnAPod() {
      const voiceDir = await mkdtemp(join(tmpdir(), "prefetch-pod-"));
      dirs.push(voiceDir);
      const runtime = await openPrefetchRuntime({ connectionString });
      try {
        const { desired } = await desiredFromInstalls({
          store: runtime.store,
          entries: [entry],
        });
        const platform = currentSpeechPlatform();
        const result = await runPrefetch({
          desired,
          deps: { ...runtime.infrastructure, voiceDir, platform },
          log: () => {},
        });
        return { result, voiceDir };
      } finally {
        await runtime.close();
      }
    }

    it("downloads through the mirror rule of the saved outbound settings, installs the model and fills the shared storage", async () => {
      const { result, voiceDir } = await prefetchOnAPod();
      expect(result.failed).toEqual([]);
      expect(result.ready).toEqual(["whisper-cpp"]);
      // The mirror, not the unreachable upstream host, served the file.
      expect(requests).toEqual(["/mirror/ggml-base.en.bin"]);
      expect(
        new Uint8Array(
          await readFile(
            join(voiceDir, "engines", "whisper-cpp", "ggml-base.en.bin"),
          ),
        ),
      ).toEqual(MODEL);
      // The platform's storage holds the file now (object index row + a file in the local folder).
      const indexed = await storageDb.pool.query(
        "SELECT namespace, sha256, adapter_id FROM storage_object",
      );
      expect(indexed.rows).toEqual([
        {
          namespace: "voice-speech",
          sha256: SHA,
          adapter_id: "storage-local.local",
        },
      ]);
      expect(
        (await readdir(storageDir, { recursive: true })).length,
      ).toBeGreaterThan(0);
    });

    it("a second pod installs from the shared storage with the mirror gone and no internet", async () => {
      mirror?.stop(true);
      mirror = undefined;
      // Even the saved mirror rule now points at a dead port: only the storage can serve.
      const before = requests.length;
      const { result, voiceDir } = await prefetchOnAPod();
      expect(result.failed).toEqual([]);
      expect(result.ready).toEqual(["whisper-cpp"]);
      expect(requests.length).toBe(before);
      expect(
        new Uint8Array(
          await readFile(
            join(voiceDir, "engines", "whisper-cpp", "ggml-base.en.bin"),
          ),
        ),
      ).toEqual(MODEL);
    });

    it("reads an encrypted setting with the app's ENCRYPTION_MASTER_KEY (a proxy URL with credentials)", async () => {
      const previous = process.env.ENCRYPTION_MASTER_KEY;
      process.env.ENCRYPTION_MASTER_KEY = "c".repeat(64);
      try {
        await putConfig({
          pluginId: "outbound-proxy",
          configId: "outbound-proxy",
          version: 2,
          data: {
            proxyUrl: encrypt("http://user:pass@127.0.0.1:1"),
            trustedCertificates: [],
            allowDirectFallback: true,
            mirrorRules: [],
          },
        });
        // The upstream is unreachable and the proxy dead: the pod's file comes from storage, but the settings read must succeed.
        const { result } = await prefetchOnAPod();
        expect(result.failed).toEqual([]);
      } finally {
        if (previous === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
        else process.env.ENCRYPTION_MASTER_KEY = previous;
      }
    });
  },
);
