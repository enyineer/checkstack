import type { z } from "zod";
import type { PluginSource } from "@checkstack/common";
import { PluginInstallError } from "./plugin-install-error";

/**
 * Narrow the open `PluginSource` envelope to an installer's own source shape.
 * The installer id is the `type`, so a mismatch is a routing bug (plain
 * Error); invalid fields are the caller's input (a `BAD_REQUEST` with the
 * field paths, shown in the install UI).
 */
export function parseInstallerSource<T extends z.ZodType>({
  source,
  type,
  schema,
}: {
  source: PluginSource;
  type: string;
  schema: T;
}): z.infer<T> {
  if (source.type !== type) {
    throw new Error(
      `Installer '${type}' cannot handle source type '${source.type}'`,
    );
  }
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new PluginInstallError(
      "BAD_REQUEST",
      `Invalid '${type}' install source: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "source"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return parsed.data;
}
