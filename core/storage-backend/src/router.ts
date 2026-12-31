import { ORPCError } from "@orpc/server";
import { implementContract, type RpcContext } from "@checkstack/backend-api";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import { storageContract } from "@checkstack/storage-common";
import {
  AdapterConfigError,
  type AdapterConfigStore,
} from "./adapter-config";
import {
  assertSettingsSecretUse,
  type AuthorizeSettings,
} from "@checkstack/secrets-backend-api";
import type { AdapterRegistry } from "./adapter-registry";
import type { RegisteredStorageAdapter } from "@checkstack/storage-backend-api";
import {
  resolveAdapterSecrets,
  type AdapterSecretResolver,
} from "./adapter-secrets";
import { storedAfterCleanup } from "./class-release";
import { runGc, type GcDeps } from "./gc";
import { startMove, type MoveDeps } from "./move";
import type { MoveStore } from "./move-store";
import type { NamespaceRegistry } from "./namespace-registry";
import type { ObjectIndex } from "./object-index";
import { buildOverview, describeAdapter } from "./overview";
import { probeAdapter } from "./probe";
import type { GcStateStore } from "./gc";
import type { PodReportStore } from "./visibility";

export interface StorageRouterDeps {
  registry: AdapterRegistry;
  configs: AdapterConfigStore;
  secrets: AdapterSecretResolver;
  namespaces: NamespaceRegistry;
  index: ObjectIndex;
  moves: MoveStore;
  gcState: GcStateStore;
  reports: PodReportStore;
  podId: string;
  moveDeps: MoveDeps;
  gcDeps: GcDeps;
}

const badRequest = ({ message }: { message: string }) =>
  new ORPCError("BAD_REQUEST", { message });

/** Map a settings validation failure to a 400 the editor can show. */
async function validated<T>({ run }: { run: () => Promise<T> }): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AdapterConfigError) {
      throw badRequest({ message: error.message });
    }
    throw error;
  }
}

/** What the caller may do with secrets in the settings of `adapter`. */
const secretUseOf =
  ({
    adapter,
    context,
  }: {
    adapter: RegisteredStorageAdapter;
    context: RpcContext;
  }): AuthorizeSettings =>
  (change) =>
    assertSettingsSecretUse({
      ...change,
      context,
      what: `${resolveText(adapter.label)} settings`,
    });

export function createStorageRouter(deps: StorageRouterDeps) {
  const os = implementContract(storageContract);
  const { registry, configs, namespaces, index, moves } = deps;

  const requireAdapter = ({ adapterId }: { adapterId: string }) => {
    const adapter = registry.get(adapterId);
    if (!adapter) {
      throw new ORPCError("NOT_FOUND", {
        message: `The storage "${adapterId}" is not installed.`,
      });
    }
    return adapter;
  };

  return os.router({
    getOverview: os.getOverview.handler(async () =>
      buildOverview({
        registry,
        configs,
        namespaces,
        index,
        moves,
        gcState: deps.gcState,
        reports: deps.reports,
        podId: deps.podId,
      }),
    ),

    saveAdapterConfig: os.saveAdapterConfig.handler(async ({ input, context }) => {
      const adapter = requireAdapter({ adapterId: input.adapterId });
      await validated({
        run: () =>
          configs.save({
            adapterId: input.adapterId,
            input: input.config,
            authorize: secretUseOf({ adapter, context }),
          }),
      });
      return describeAdapter({ adapter, configs });
    }),

    testAdapter: os.testAdapter.handler(async ({ input, context }) => {
      const adapter = requireAdapter({ adapterId: input.adapterId });
      const config = await validated({
        run: () =>
          configs.candidate({
            adapterId: input.adapterId,
            ...(input.config ? { input: input.config } : {}),
            authorize: secretUseOf({ adapter, context }),
          }),
      });
      if (config === undefined) {
        return {
          ok: false,
          message: "Fill in the settings first.",
          steps: [],
        };
      }
      return probeAdapter({
        adapter,
        config: () =>
          resolveAdapterSecrets({ secrets: deps.secrets, adapter, config }),
        podId: deps.podId,
      });
    }),

    selectAdapter: os.selectAdapter.handler(async ({ input }) => {
      const { sizeClass, adapterId } = input;
      const running = await moves.get({ sizeClass });
      if (running.status === "running") {
        throw new ORPCError("CONFLICT", {
          message:
            "These files are being moved right now. Try again when the move has finished.",
        });
      }
      if (adapterId === null) {
        if (sizeClass === "small") {
          throw badRequest({
            message:
              "Small files always need a place to go. Choose another one instead.",
          });
        }
        const stored = await storedAfterCleanup({
          namespaces,
          index,
          gcDeps: deps.gcDeps,
          sizeClass,
        });
        if (stored > 0) {
          throw badRequest({
            message:
              "Large files are still in use. Remove them where they are used, then turn large files off.",
          });
        }
      } else {
        const adapter = requireAdapter({ adapterId });
        if (!adapter.sizeClasses.includes(sizeClass)) {
          throw badRequest({
            message: `${resolveText(adapter.label)} cannot store ${sizeClass} files.`,
          });
        }
        if (!(await configs.isConfigured({ adapterId }))) {
          throw badRequest({
            message: `Save ${resolveText(adapter.label)}'s settings before choosing it.`,
          });
        }
      }
      await configs.select({ sizeClass, adapterId });
      return configs.classSelection({ sizeClass });
    }),

    startMove: os.startMove.handler(async ({ input }) =>
      startMove({ deps: deps.moveDeps, sizeClass: input.sizeClass }),
    ),

    runGc: os.runGc.handler(async ({ input }) => {
      if (input.namespace && !namespaces.get(input.namespace)) {
        throw new ORPCError("NOT_FOUND", {
          message: `No installed feature stores files under "${input.namespace}".`,
        });
      }
      try {
        return {
          results: await runGc({
            deps: deps.gcDeps,
            ...(input.namespace ? { namespace: input.namespace } : {}),
          }),
        };
      } catch (error) {
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: `The clean-up failed: ${extractErrorMessage(error)}`,
        });
      }
    }),
  });
}
