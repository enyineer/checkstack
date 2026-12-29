import { z } from "zod";
import { createClientDefinition, proc, whenInput } from "@checkstack/common";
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
        "Get where files are stored: the storage option (adapter) for small and for large files, every available option with what it needs, how much each feature stores, running moves and whether every server sees a shared folder.",
    },
  }).output(StorageOverviewSchema),

  saveAdapterConfig: proc({
    userType: "user",
    access: [storageAccess.manage],
    operationType: "mutation",
    accessNote: {
      summary:
        "Using a secret needs more than storage.manage. A saved secret that would go to a changed address must be entered again or cleared, unless the caller holds secrets.secret-reference.operate. Naming a new secret needs that rule and read access to the secret. Trusted services are exempt.",
    },
    docs: {
      summary:
        "Save the settings of a storage option. A blank secret keeps the stored one. Does not change where new files go.",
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
    accessNote: {
      summary:
        "Using a secret needs more than storage.manage. A saved secret that would go to a changed address must be entered again or cleared, unless the caller holds secrets.secret-reference.operate. Naming a new secret needs that rule and read access to the secret. Trusted services are exempt.",
    },
    docs: {
      summary: "Test a storage option: write, read back, compare and delete a small file",
      description:
        "With a config in the body the unsaved settings are tested (a blank secret uses the stored one); without it the saved settings are.",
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
      label: "Choose where new files go",
      effect: "mutate",
      // Turning files off deletes the ones nobody uses.
      destructiveWhen: whenInput({
        schema: z.object({ adapterId: z.unknown() }),
        is: ({ adapterId }) => adapterId === null,
      }),
      description:
        "Choose the storage option (adapterId) for NEW small or large files. Existing files stay readable where they are; use {{tool:storage.startMove}} to move them. Pass null for large files to turn them off: files nobody uses anymore are deleted first, and it is refused while a feature still uses one. The option must be set up and tested first in Settings > Platform > Storage.",
      preview: {
        summary: "Store new files ({input.sizeClass}) on {input.adapterId}.",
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
      label: "Move stored files",
      effect: "mutate",
      description:
        "Move every small or every large file to the storage option chosen for it. Each file is compared by SHA-256 before the old copy is deleted. Runs in the background; read progress with {{tool:storage.getOverview}}.",
      preview: {
        summary: "Move every {input.sizeClass} file to the storage chosen for it.",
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
      label: "Clean up unused files",
      effect: "destructive",
      description:
        "Delete stored files that no feature uses anymore and that are older than 24 hours. Pass a namespace (an id from {{tool:storage.getOverview}}) to clean up one feature; without it all are cleaned up.",
      preview: { summary: "Delete stored files that nothing uses anymore." },
    },
  })
    .input(z.object({ namespace: StorageNamespaceIdSchema.optional() }))
    .output(z.object({ results: z.array(GcSummarySchema).max(200) })),
};

export type StorageContract = typeof storageContract;

export const StorageApi = createClientDefinition({ plugin: pluginMetadata, contract: storageContract });
