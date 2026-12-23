/**
 * The SECOND Checkstack process of the speech smoke test. It knows nothing of
 * the process that stored the files except the shared settings: it opens the
 * same Postgres schema (the object index) and the same storage target (MinIO
 * bucket or folder), reads each object back through the storage API, re-hashes
 * it and prints one JSON line.
 *
 * Input (env `SPEECH_READER_INPUT`, JSON): `{ pgUrl, schema, target, objects }`.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import * as storageSchema from "../../core/storage-backend/src/schema";
import { watchLiveMemory } from "./live-memory";
import { openExistingTestSchema } from "../../core/test-utils-backend/src/with-test-db";
import { buildSpeechStorage } from "./speech-storage-harness";

const InputSchema = z.object({
  pgUrl: z.string(),
  schema: z.string().regex(/^[a-z0-9_]+$/),
  target: z.object({
    adapterId: z.string(),
    input: z.record(z.string(), z.unknown()),
    namespace: z.string(),
  }),
  objects: z.array(z.object({ sha256: z.string() })),
});

const input = InputSchema.parse(
  JSON.parse(process.env.SPEECH_READER_INPUT ?? "{}"),
);
const opened = openExistingTestSchema({
  schema: storageSchema,
  schemaName: input.schema,
  connectionString: input.pgUrl,
});
try {
  const storage = await buildSpeechStorage({
    db: opened.db,
    target: input.target,
  });
  // Warm up, THEN measure. The first read through a freshly built storage service
  // makes the runtime initialize ~69 MB of heap and external memory once (code,
  // client state; measured: constant whatever the object size, no resident-memory
  // growth, and it lands before the first byte is read). Whether that happens
  // before or after the baseline is a race, so an unlucky run counted it as
  // "growth" and failed the bound. Reading one byte first moves it before the
  // baseline; what is left is what the READ itself holds, which is what a
  // buffering implementation would blow up.
  const first = input.objects[0];
  if (first) {
    const probe = await storage.get({
      namespace: input.target.namespace,
      sha256: first.sha256,
      range: { start: 0, endInclusive: 0 },
    });
    await probe?.stream.cancel();
  }
  const watch = watchLiveMemory();
  const results: Array<{
    sha256: string;
    actualSha256: string;
    size: number;
    adapterId: string;
  }> = [];
  for (const object of input.objects) {
    const read = await storage.get({
      namespace: input.target.namespace,
      sha256: object.sha256,
    });
    if (!read)
      throw new Error(
        `object ${object.sha256} not found by the second process`,
      );
    const hash = createHash("sha256");
    let size = 0;
    const reader = read.stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      size += value.byteLength;
    }
    results.push({
      sha256: object.sha256,
      actualSha256: hash.digest("hex"),
      size,
      adapterId: read.adapterId,
    });
  }
  const memory = watch.stop();
  console.log(JSON.stringify({ pid: process.pid, results, ...memory }));
} finally {
  await opened.close();
}
