import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { storageAccess } from "./access";

/**
 * Settings > Platform > Storage (`/settings/storage`): where features keep
 * their files. One section lists the size classes with their adapter, the
 * adapter library, usage per feature and the move / clean-up controls; an
 * adapter's own setup is a sub-page (`/settings/storage/adapter/:adapterId`).
 */
export const storageSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "storage",
  group: "platform",
  label: "Storage",
  description:
    "Where features keep their files: S3-compatible storage, a local folder or Postgres.",
  icon: "HardDrive",
  routes: { page: "home" },
  subRoutes: [
    {
      path: "/adapter/:adapterId",
      label: "Adapter setup",
      key: "adapter",
    },
  ],
  keywords: [
    "s3",
    "minio",
    "bucket",
    "blob",
    "files",
    "models",
    "local folder",
    "volume",
    "object storage",
  ],
  order: 4,
  sections: [
    {
      id: "adapters",
      label: "Adapters and usage",
      description:
        "Pick where small and large files are stored, set up an adapter and see what each feature uses.",
      keywords: ["move", "migrate", "clean up", "gc", "usage", "bytes"],
      gate: { anyRule: [storageAccess.manage] },
      aiTools: [
        "storage.getOverview",
        "storage.selectAdapter",
        "storage.startMove",
        "storage.runGc",
      ],
    },
  ],
});
