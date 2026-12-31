import path from "node:path";

/**
 * The persistent data volume of this host: `CHECKSTACK_DATA_DIR`, else `.data/`
 * under the working directory. The same convention the managed script-package
 * store uses (the container image sets it to `/app/data`, a volume).
 */
export function resolveDataDir({
  env = process.env,
}: { env?: NodeJS.ProcessEnv } = {}): string {
  const configured = env.CHECKSTACK_DATA_DIR;
  if (configured && configured.trim().length > 0)
    return path.resolve(configured);
  return path.resolve(process.cwd(), ".data");
}

/** `<dataDir>/voice`: engines and models (`engines/`) and in-flight downloads (`downloads/`) of the speech library. */
export function resolveVoiceDir({
  env = process.env,
}: { env?: NodeJS.ProcessEnv } = {}): string {
  return path.join(resolveDataDir({ env }), "voice");
}
