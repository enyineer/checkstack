import { z } from "zod";
import { createClientDefinition, proc } from "@checkstack/common";
import { storageAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  AdapterInfoSchema,
  ClassSelectionSchema,
  GcSummarySchema,
  MoveStateSchema,
  ProbeResultSchema,
  StorageAdapterIdSchema,
  StorageNamespaceIdSchema,
  StorageOverviewSchema,
  StorageSizeClassSchema,
} from "./schemas";

/**
 * Storage RPC contract.
 *
 * Storage is cluster-wide infrastructure, so every procedure is global: no team
 * scoping, no per-object grants. `storage.read` shows adapters, status and
 * usage (never a credential); `storage.manage` changes them.
 */
export const storageContract = {
  getOverview: proc({
    userType: "user",
    access: [storageAccess.read],
    ai: {
      label: "Get storage overview",
      effect: "read",
      description:
        "Get where files are stored: the adapter of each size class, every available adapter with its requirements, usage per feature, running moves and whether every instance sees a shared folder.",
    },
  }).output(StorageOverviewSchema),

  saveAdapterConfig: proc({
    userType: "user",
    access: [storageAccess.manage],
    operationType: "mutation",
    docs: {
      summary:
        "Save an adapter's settings. A blank secret keeps the stored one. Does not change which adapter stores new files.",
    },
    ai: {
      exclude:
        "Carries storage credentials (access keys); an administrator enters them in Settings > Platform > Storage.",
    },
  })
    .input(
      z.object({
        adapterId: StorageAdapterIdSchema,
        config: z.record(z.string().max(100), z.unknown()),
      }),
    )
    .output(AdapterInfoSchema),

  testAdapter: proc({
    userType: "user",
    access: [storageAccess.manage],
    operationType: "mutation",
    docs: {
      summary:
        "Test an adapter: write, read back, verify and delete a probe object. With a config in the body the unsaved settings are tested (a blank secret uses the stored one); without it the saved settings are.",
    },
    ai: {
      exclude:
        "Carries storage credentials in its input; an administrator tests in Settings > Platform > Storage.",
    },
  })
    .input(
      z.object({
        adapterId: StorageAdapterIdSchema,
        config: z.record(z.string().max(100), z.unknown()).optional(),
      }),
    )
    .output(ProbeResultSchema),

  selectAdapter: proc({
    userType: "user",
    access: [storageAccess.manage],
    ai: {
      label: "Select storage adapter",
      effect: "mutate",
      description:
        "Choose the adapter that stores NEW files of a size class (small or large). Existing files stay readable where they are; use {{tool:storage.startMove}} to move them. A large class can be left without an adapter by passing null once no file that a feature still uses is stored in it (files nothing references are cleaned up first). The adapter must be saved and tested first in Settings > Platform > Storage.",
      preview: {
        summary: "Store new files of one size class on {input.adapterId}.",
      },
    },
  })
    .input(
      z.object({
        sizeClass: StorageSizeClassSchema,
        adapterId: StorageAdapterIdSchema.nullable(),
      }),
    )
    .output(ClassSelectionSchema),

  startMove: proc({
    userType: "user",
    access: [storageAccess.manage],
    ai: {
      label: "Start storage move",
      effect: "mutate",
      description:
        "Move every file of a size class that is not on its chosen adapter onto it, verifying each by SHA-256 before the old copy is removed. Runs in the background; read progress with {{tool:storage.getOverview}}.",
      preview: {
        summary: "Move every file of one size class onto its chosen adapter.",
      },
    },
  })
    .input(z.object({ sizeClass: StorageSizeClassSchema }))
    .output(
      z.object({
        started: z.boolean(),
        reason: z.string().max(1000).optional(),
        state: MoveStateSchema,
      }),
    ),

  runGc: proc({
    userType: "user",
    access: [storageAccess.manage],
    ai: {
      label: "Run storage garbage collection",
      effect: "destructive",
      description:
        "Delete stored files that no feature references any more and that are older than the grace period. Without a namespace every namespace is cleaned. Find namespaces with {{tool:storage.getOverview}}.",
      preview: { summary: "Delete unreferenced stored files." },
    },
  })
    .input(z.object({ namespace: StorageNamespaceIdSchema.optional() }))
    .output(z.object({ results: z.array(GcSummarySchema).max(200) })),
};

export type StorageContract = typeof storageContract;

export const StorageApi = createClientDefinition({ plugin: pluginMetadata, contract: storageContract });
