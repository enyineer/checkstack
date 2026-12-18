import path from "node:path";
import { defineForm, field } from "@checkstack/common";
import { z } from "zod";

/** Where objects live when no folder is configured: `<data dir>/storage`. */
export function defaultStorageDirectory({
  env = process.env,
}: { env?: NodeJS.ProcessEnv } = {}): string {
  const configured = env.CHECKSTACK_DATA_DIR?.trim();
  const dataDir = configured
    ? path.resolve(configured)
    : path.resolve(process.cwd(), ".data");
  return path.join(dataDir, "storage");
}

export const localConfigForm = defineForm(
  z.object({
    directory: field
      .text({
        label: "Folder",
        description:
          "Absolute path of the folder that holds the files. Leave empty to use the data folder of this instance (CHECKSTACK_DATA_DIR/storage). With more than one instance it must be the SAME shared volume on every one of them.",
        placeholder: "/var/lib/checkstack/storage",
        section: "location",
        destination: true,
      })
      .max(500)
      .refine(
        (value) => path.isAbsolute(value),
        "Use an absolute path, for example /var/lib/checkstack/storage",
      )
      .optional(),
  }),
  {
    sections: [
      {
        id: "location",
        title: "Location",
        description: "The folder that holds the files.",
      },
    ],
    summary: (value) =>
      `Stores files in ${value.directory ?? defaultStorageDirectory()}`,
  },
);

export const localConfigSchema = localConfigForm.schema;
export type LocalConfig = z.infer<typeof localConfigSchema>;

/** The folder a config resolves to (the default when none is set). */
export function resolveDirectory({
  config,
  env,
}: {
  config: LocalConfig;
  env?: NodeJS.ProcessEnv;
}): string {
  return path.resolve(config.directory ?? defaultStorageDirectory({ env }));
}
