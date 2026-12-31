import { legacyApi } from "./legacy-api";
import { hostServices } from "@checkstack/backend-api/host";
import {
  createBackendPlugin,
  coreServices,
  coreHooks,
  runOnce,
  configRegistryValidatorExtensionPoint,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { countLabel } from "@checkstack/common";
import { createConfigRegistryValidators } from "./config-registry-validators";
import { PLATFORM_GUIDANCE_SECTIONS } from "./platform-guidance";
import {
  aiCapabilities,
  aiContract,
  pluginMetadata,
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID } from "@checkstack/ai-common";
import { integrationProviderExtensionPoint, connectionStoreRef } from "@checkstack/integration-backend-api";
import {
  aiToolExtensionPoint,
  aiGuidanceExtensionPoint,
  aiSkillExtensionPoint,
  aiSystemScopeExtensionPoint,
  aiScriptContextExtensionPoint,
  aiScriptContextCatalogRef,
  aiSkillResolverRef,
  aiAgentRunnerRef,
  aiModelConnectionsRef,
} from "@checkstack/ai-backend-api";
import { createAiSkillRegistry } from "./skill-registry";
import { createScriptContextCatalog } from "./script-contexts";
import { createAiSkillStore } from "./skill-store";
import { createAiSkillResolver } from "./skill-resolver";
import { builtinAiSkills } from "./builtin-skills";
import { createAiToolRegistry } from "./tool-registry";
import { createAiToolResolver, type TeamGrantLookup } from "./resolver";
import {
  createGuidanceExtensionPoint,
  createRegistryExtensionPoints,
} from "./registry-wiring";
import { createGuidanceRegistry } from "./guidance";
import { createContractToolSync } from "./contract-tools";
import { collectNamedResourceTypes } from "./projection";
import type { ContractToolSync } from "./contract-tools";
import {
  createBearerToolExecutor,
  createPrincipalRpcClients,
} from "./tool-executor";
import { createFindToolsTool } from "./tools/find-tools";
import { buildCompositeTools } from "./tools/composite-tools";
import { createOpenAiCompatibleProvider } from "./openai-provider";
import { createAiRouter } from "./router";
import {
  buildMcpResourceMetadataUrl,
  createMcpRequestHandler,
} from "./mcp/server";
import { createProposeApplyMutator } from "./mcp/mutator";
import { DOCS_INDEX } from "./generated/docs-index";
import { AuthApi } from "@checkstack/auth-common";
import { createAiToolCallStore } from "./propose-apply/store";
import { hashToolArgs } from "./propose-apply/args-hash";
import { createProposeApplyService } from "./propose-apply/service";
import { createAgentRunner } from "./agent-runner";
import { callConversationEngineExtensionPoint } from "@checkstack/voice-backend-api";
import { createScopedCache } from "@checkstack/cache-api";
import { createCallAssistant } from "./call-assistant/call-assistant";
import { createAiConversationStore } from "./chat/conversation-store";
import { createAiMemoryStore } from "./memory-store";
import { createMemoryTools } from "./tools/memory-tools";
import { createResourceDeletedListener } from "./resource-deleted-listener";
import { createScopedSystemAccessResolver } from "./system-access-resolver";
import { AiSystemScopeRegistry } from "./system-scope";
import { createChatService } from "./chat/chat-service";
import { createChatConnectionResolver } from "./chat/connection-resolver";
import { deleteUserData } from "./user-data-cleanup";
import { createChatRequestHandler } from "./chat/chat-handler";
import { createToolInputRedactor } from "./redact-input";
import { createActiveChatStreams } from "./chat/active-streams";
import { enforceToolBudget } from "./rate-limit/tool-budget";
import { enforceSpendCap, recordSpend } from "./rate-limit/spend-ledger";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { aiToolCallsCounter } from "./usage-counter";
import * as schema from "./schema";

/** How often the background sweep flips expired `proposed` rows to `expired`. */
const PROPOSAL_SWEEP_INTERVAL_MS = 60_000;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// AI Platform Plugin — Phase 1 (spine + integration)
//
// Delivers the transport-agnostic tool registry (the spine), the two
// extension points, the principal -> allowed-tools resolver, the shared
// zod -> JSON-Schema serializer, the OpenAI-compatible integration provider,
// and a handful of read-only projected tools. Transports (MCP, chat) and
// mutating propose/apply land in later phases.
//
// State & scale: the only state Phase 1 introduces is the in-memory tool
// REGISTRY, which is rebuilt identically from buffered extension-point
// registrations on every pod at boot (it is derived, deterministic, and not a
// queryable source of truth) — every pod resolves the same tool set for the
// same principal. No durable AI state ships in this phase.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    // Chat turns are long-lived SSE responses. On a graceful shutdown they are
    // ended with a "server restarting, resume" notice BEFORE the request drain
    // (so a stream never holds the drain up and is never cut mid-event), and
    // the client offers to resume on a surviving pod.
    const chatStreams = createActiveChatStreams();
    env.onUserDeleted({
      handler: async ({ userId, tx }) => {
        await deleteUserData({ db: tx, userId });
      },
    });

    env.registerShutdownHook({
      name: "end-chat-streams",
      phase: "quiesce",
      timeoutMs: 3000,
      run: async () => {
        await chatStreams.endAll();
      },
    });
    // The proposal-expiry sweep timer (started in init). Idempotent: shared by
    // the graceful shutdown hook and the plugin removal cleanup.
    let sweepTimer: ReturnType<typeof setInterval> | undefined;
    const stopProposalSweep = runOnce(async () => {
      if (sweepTimer) clearInterval(sweepTimer);
      sweepTimer = undefined;
    });
    env.registerShutdownHook({
      name: "stop-proposal-sweep",
      run: stopProposalSweep,
    });
    env.registerCleanup({ name: "stop-proposal-sweep", run: stopProposalSweep });
    const registry = createAiToolRegistry();
    // The auth service resolves in init; the resolver reads it lazily so team
    // grants can offer a tool to a caller who lacks the global rule.
    let teamGrants: TeamGrantLookup | undefined;
    const resolver = createAiToolResolver({
      registry,
      getTeamGrants: () => teamGrants,
    });

    env.registerCapabilities(Object.values(aiCapabilities));

    const { toolExtensionPoint } = createRegistryExtensionPoints({ registry });

    // Domain prompt sections contributed by the plugins that own each domain.
    // Placeholders and tool references resolve against the live registry.
    const guidance = createGuidanceRegistry({
      resolveName: (name) => registry.resolveName(name),
    });
    // Settings and secrets guidance (owners cannot depend on ai-backend).
    for (const section of PLATFORM_GUIDANCE_SECTIONS) {
      guidance.register(section);
    }

    // `system.issues` is the projected `triage.getIssues` procedure, so
    // ai-backend registers no signal extension point of its own.

    // Path 1 — hand-authored composite tools.
    env.registerExtensionPoint({ ref: aiToolExtensionPoint, create: toolExtensionPoint });
    // Contract-projected tools need no extension point: every procedure whose
    // contract declares `ai` exposure is projected from the live contract map in
    // afterPluginsReady (see `contractSync` below), so ai-backend imports no
    // plugin's `*-common`.
    env.registerExtensionPoint({
      ref: aiGuidanceExtensionPoint,
      create: createGuidanceExtensionPoint({ guidance }),
    }
    );

    // The access rules gating a "system" (for `system`-scoped memories) are
    // contributed by the plugin that owns systems, so ai-backend imports no
    // domain package. Buffered here; read lazily when a memory is accessed.
    const systemScope = new AiSystemScopeRegistry();
    env.registerExtensionPoint({
      ref: aiSystemScopeExtensionPoint,
      create: ({ plugin }) =>
      systemScope.forOwner({ pluginId: plugin.pluginId }),
    }
    );

    // Validators of the opaque plugin configs a contract carries
    // (`registryConfig` markers), contributed by the platform plugin that owns
    // each registry; the generated dry runs check those configs with them.
    // The key is the registry id a `registryConfig` marker names
    // (`<pluginId>.<registry>`); a plugin may only contribute a validator for a
    // registry in its own namespace.
    const registryValidators = createConfigRegistryValidators();
    env.registerExtensionPoint({
      ref: configRegistryValidatorExtensionPoint,
      create: ({ plugin }) =>
        registryValidators.forOwner({ pluginId: plugin.pluginId }),
    });

    // Script contexts (where a script lives, with its SDK module and env table)
    // are contributed by the plugin that owns the runner. A duplicate id throws.
    const scriptContexts = createScriptContextCatalog();
    env.registerExtensionPoint({
      ref: aiScriptContextExtensionPoint,
      create: ({ plugin }) => ({
        register: (context) =>
          scriptContexts.register({ context, owner: plugin }),
      }),
    });

    // Builtin AI skills (reusable prompt templates). The registry is created in
    // register() so plugins can contribute via the extension point during their
    // own register/init; the DB-backed user-skill store + resolver are bound in
    // init() (after migrations).
    const skillRegistry = createAiSkillRegistry();
    env.registerExtensionPoint({
      ref: aiSkillExtensionPoint,
      create: ({ plugin }) => ({
      register: (skill) => skillRegistry.register({ skill, plugin }),
    }),
    });

    // Shared, register-scope ref so BOTH init (which builds the contract sync
    // from the contract registry) and afterPluginsReady (which runs it once every
    // plugin has registered its router) reach the same instance.
    let contractSync: ContractToolSync | undefined;
    // Wired in init, read by the system-deleted hook subscription below.
    let memoryStoreRef: ReturnType<typeof createAiMemoryStore> | undefined;

    env.registerInit({
      clients: { auth: AuthApi },
      schema,
      deps: {
        logger: coreServices.logger,
        rpc: coreServices.rpc,
        rpcClient: coreServices.rpcClient,
        rpcClientAsUser: hostServices.rpcClientAsUser,
        auth: coreServices.auth,
        eventBus: coreServices.eventBus,
        cacheManager: coreServices.cacheManager,
        contractRegistry: hostServices.contractRegistry,
      },
      init: async ({ clients,
        logger,
        database,
        rpc,
        rpcClient,
        rpcClientAsUser,
        auth,
        eventBus,
        cacheManager,
        contractRegistry,
      }) => {
        // Opt-in anonymous usage reporting (see usage-reporting-backend).
        aiToolCallsCounter.current = env
          .getExtensionPoint(usageMetricsExtensionPoint)
          .register({ kind: "counter",
              id: "tool_calls",
              label: "AI tool calls",
              description: "How often each AI tool is called, by tool name (third-party tools are folded into third_party).",
              unit: "calls",
              // Labels are tool names that start with the owning plugin id; a
              // third-party plugin's tool is reported as `third_party`.
              pluginScopedLabels: { foldInto: "third_party" },
            },
          );

        logger.debug("🔌 Initializing AI Backend...");

        teamGrants = {
          hasTypeGrant: async ({ userId, userType, objectType, action }) => {
            const { hasGrant } = await auth.hasAnyTypeGrant({
              userId,
              userType,
              objectType,
              action,
              // A create-capability grant opens the authoring tools too, as
              // the `type-scoped` gate does.
              includeCreator: true,
            });
            return hasGrant;
          },
        };

        const db = database as SafeDatabase<typeof schema>;

        // Loopback base URL for the user-scoped RPC clients (chat + router
        // propose/apply) and the MCP executor: they re-enter `/api` as the
        // ORIGINATING user so handler authz + per-resource/team scope apply.
        const internalUrl = process.env.INTERNAL_URL || "http://localhost:3000";

        // Phase 3: the audit log + propose/apply token store (the proposed row
        // IS the token). Shared Postgres — scale-correct across pods.
        const store = createAiToolCallStore({ db });
        const redactInput = createToolInputRedactor({
          validators: registryValidators,
        });
        const proposeApply = createProposeApplyService({
          registry,
          resolver,
          store,
          eventBus,
          redactInput,
          getResourceTypes: () =>
            collectNamedResourceTypes({ contracts: contractRegistry.getContracts() }),
        });

        // Phase 4: durable conversation + message persistence (shared Postgres,
        // continuable from any pod — state-and-scale §9).
        const conversations = createAiConversationStore({ db });

        // Durable operator memory (state-and-scale §9). The system-scope access
        // resolver is built from the TRUSTED service client (the auth
        // `listAccessibleObjectIds` query is `userType: "service"`); it gates
        // `system`-scoped recall/save/delete by the SAME team grants the
        // catalog's own list endpoints apply.
        const memoryStore = createAiMemoryStore({ db });
        memoryStoreRef = memoryStore;
        const systemAccessResolver = createScopedSystemAccessResolver({
          rpcClient,
          systemScope,
        });

        // AI skills: user-authored skills (DB) + builtin skills (registry),
        // merged by the resolver. Exposed as a service so automation-backend's
        // `ai_analyze` action + its option resolver can read the catalog.
        const skillStore = createAiSkillStore({ db });
        const skillResolver = createAiSkillResolver({
          registry: skillRegistry,
          store: skillStore,
        });
        env.registerService({ ref: aiSkillResolverRef, impl: skillResolver });
        env.registerService({ ref: aiScriptContextCatalogRef, impl: scriptContexts });

        // Lists selectable AI integrations for the chat picker (§14.6). Reads
        // the REDACTED connection config (configPreview) — the apiKey is never
        // present here, only the non-secret model UX metadata.
        const openAiProviderId = `${pluginMetadata.pluginId}.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}`;
        const chatIntegrationLister = {
          async list() {
            const connectionStore = await env.getService(connectionStoreRef);
            const connections =
              await connectionStore.listConnections(openAiProviderId);
            return connections.flatMap((conn) => {
              const preview = conn.configPreview;
              const defaultModel = preview.defaultModel;
              if (typeof defaultModel !== "string") return [];
              const availableModels = Array.isArray(preview.availableModels)
                ? preview.availableModels.filter(
                    (m): m is string => typeof m === "string",
                  )
                : undefined;
              return [
                {
                  connectionId: conn.id,
                  name: conn.name,
                  defaultModel,
                  availableModels,
                },
              ];
            });
          },
        };

        // Register ALL hand-authored composite tools through the SAME extension
        // point external plugins use, from the SINGLE shared `buildCompositeTools`
        // factory. The factory is the one source of truth for the composite set
        // (the two propose tools + docs grounding + script context/test +
        // capability catalog), and the systemic-authz / e2e tests build their
        // registry from the SAME factory, so a new fan-out read tool added here
        // is automatically covered by the authz guard. The underlying RPC calls
        // go through the trusted service client; the resolver gate + the
        // propose/apply re-check (mutate tools) and the in-`execute` per-context
        // re-check (composite read tools) are the authorization authority.
        const skillExt = env.getExtensionPoint(aiSkillExtensionPoint);
        for (const skill of builtinAiSkills) skillExt.register(skill);
        const toolExt = env.getExtensionPoint(aiToolExtensionPoint);
        for (const tool of buildCompositeTools()) {
          toolExt.register(tool);
        }

        // Tool discovery: only core tools are offered to chat / headless agents
        // at first; `ai.findTools` ranks the principal's allowed tools by keyword
        // and the loops activate what it returns. It lists exactly what the
        // resolver allows on the calling transport, so it can never disclose a
        // tool the principal may not call.
        toolExt.register(createFindToolsTool({
            getCandidates: ({ principal, transport }) =>
              resolver.resolveToolsAsync(principal, { transport }),
          }));

        // Projects every procedure with `ai` exposure into the registry. Run in
        // afterPluginsReady (all routers registered) and again whenever the
        // contract map changes (runtime plugin install / removal).
        contractSync = createContractToolSync({
          registry,
          getContracts: () => contractRegistry.getContracts(),
          getVersion: (pluginId) => contractRegistry.getVersion?.(pluginId) ?? 1,
          registryValidators,
          logger,
        });

        // Operator-memory tools (searchMemory / saveMemory / deleteMemory).
        // Same extension point; offered to chat and (read + mutate only, the
        // runner filters `destructive`) the automation agent.
        for (const tool of createMemoryTools({
          store: memoryStore,
          resolver: systemAccessResolver,
        })) {
          toolExt.register(tool);
        }

        // Register the OpenAI-compatible integration provider so it appears in
        // the generic Connections settings UI (DynamicForm-driven). Done at
        // init so `integrationProviderExtensionPoint` is resolvable.
        const integrationExt = env.getExtensionPoint(
          integrationProviderExtensionPoint,
        );
        integrationExt.register(
          createOpenAiCompatibleProvider({
            skillResolver,
          }),
        );

        // Expose the AI introspection + propose/apply + conversation contract.
        rpc.registerRouter({
          router: createAiRouter({
            resolver,
            registry,
            proposeApply,
            conversations,
            memoryStore,
            systemAccessResolver,
            skillStore,
            skillResolver,
            integrations: chatIntegrationLister,
            internalUrl,
          }),
          contract: aiContract,
          legacyApi,
        }
        );

        // Per-principal tool RATE-LIMIT BUDGET (§14.5): a shared-Postgres
        // rolling-window counter over ai_tool_calls. Enforced on tool execution
        // by BOTH transports (MCP tools/call below + the chat agent loop), so
        // the cap holds across all pods.
        const enforceBudget = async (principal: {
          kind: "user" | "application";
          id: string;
        }): Promise<void> => {
          await enforceToolBudget({ db, principal });
        };

        // Mount the stateless Streamable-HTTP MCP endpoint at /api/ai/mcp.
        // Authn: the bearer OAuth token resolves to a narrowed principal via
        // the platform auth strategy; tools/call re-enters the live router so
        // handler authz holds. The endpoint is always mounted; whether a token
        // can be MINTED is gated by the auth-backend MCP/OAuth enable toggle.
        const mcpHandler = createMcpRequestHandler({
          registry,
          resolver,
          executor: createBearerToolExecutor({ resolver, internalUrl }),
          auth,
          mutator: createProposeApplyMutator({
            proposeApply,
            clients: createPrincipalRpcClients({ internalUrl }),
          }),
          // The admin cap on write tools lives in auth-backend's shared config.
          getWriteToolsPolicy: async () => {
            const { writeTools } = await clients.auth
              .getMcpWriteToolsPolicy();
            return writeTools;
          },
          getGuidanceSections: ({ principalTools }) =>
            guidance.buildGuidanceSections({ principalTools }),
          listSkills: () => skillResolver.list("chat"),
          docs: DOCS_INDEX,
          enforceBudget,
          resourceMetadataUrl: process.env.BASE_URL
            ? buildMcpResourceMetadataUrl({ baseUrl: process.env.BASE_URL })
            : undefined,
          recordExecuted: async ({ principal, toolName, argsHash }) => {
            await store.recordExecuted({
              principal,
              transport: "mcp",
              toolName,
              argsHash,
            });
          },
        });
        rpc.registerHttpHandler({ handler: mcpHandler, path: "/mcp" });

        // Phase 4: the streaming chat agent loop at /api/ai/chat. Credentials
        // are resolved BACKEND-side from the integration connection store and
        // never leave the backend. Read tools re-enter the live router as the
        // logged-in user (handler authz holds); mutating/destructive tools go
        // through propose/apply and surface a confirm card.
        const chatConnectionResolver = createChatConnectionResolver({
          getConnection: async (connectionId) => {
            const connectionStore = await env.getService(connectionStoreRef);
            return await connectionStore.getConnectionWithCredentials(connectionId);
          },
        });

        // Headless agent runner (the engine behind the automation "AI Action").
        // Exposed as a service so automation-backend can drive a bounded agent
        // task as the run's `runAs` principal without ai-backend depending on
        // automation-backend. Reuses the same resolver + connection resolution
        // as chat; runs no human-gated propose/apply (the action auto-applies
        // non-destructive tools through the principal's own client).
        env.registerService({
          ref: aiModelConnectionsRef,
          impl: chatConnectionResolver,
        });
        env.registerService({
          ref: aiAgentRunnerRef,
          impl: createAgentRunner({
            resolver,
            resolveConnection: (connectionId) =>
              chatConnectionResolver.resolve({ connectionId }),
            // Unattended runs are metered like chat and calls: the
            // connection's spend cap, the shared ledger and the tool budget.
            meter: {
              enforceSpendCap: ({ principal, connectionId, connection }) =>
                enforceSpendCap({
                  db,
                  integrationId: connectionId,
                  principal,
                  cap: connection.spendCap,
                }),
              recordSpend: ({ principal, connectionId, model, usage }) =>
                recordSpend({ db, integrationId: connectionId, principal, model, usage }),
              enforceToolBudget: ({ principal }) => enforceToolBudget({ db, principal }),
            },
            guidance,
            // Audit every AI-action tool call into the durable AI tool-call log
            // under the `automation` transport (best-effort).
            recordToolCall: async ({
              principal,
              toolName,
              effect,
              input,
              ok,
              error,
            }) => {
              if (principal.type !== "user" && principal.type !== "application") {
                return;
              }
              const auditPrincipal = {
                kind: principal.type,
                id: principal.id,
              } as const;
              const argsHash = hashToolArgs(input);
              try {
                await (ok
                  ? store.recordExecuted({
                      principal: auditPrincipal,
                      transport: "automation",
                      toolName,
                      argsHash,
                    })
                  : store.recordFailed({
                      principal: auditPrincipal,
                      transport: "automation",
                      toolName,
                      effect,
                      argsHash,
                      error: error ?? "unknown error",
                    }));
              } catch {
                // Best-effort audit; never break the agent loop.
              }
            },
          }),
        }
        );
        // The assistant behind voice calls (assistant-written speech and
        // assistant-mode listen steps). Contributed to the voice platform's
        // extension point (voice never imports ai); with no AI connection it
        // reports itself unavailable and calls speak their fixed fallbacks.
        // It acts as the CALLEE with read-only tools of operational plugins
        // (see call-assistant/read-only-tools.ts) and speaks through the AI
        // connection an administrator chose for calls (a voice setting; it is
        // never picked implicitly). Calls are metered like chat: the
        // connection's per-user spend cap is enforced before each request and
        // the tokens are written to the shared ledger, and every tool call
        // counts against the per-user tool budget.
        env.getExtensionPoint(callConversationEngineExtensionPoint).register(
          createCallAssistant({
            resolver,
            // Shared by all pods: the next turn may be answered by another one.
            cache: createScopedCache({
              pluginId: pluginMetadata.pluginId,
              provider: cacheManager.getProvider(),
            }),
            listConnections: async () => {
              const connections = await chatIntegrationLister.list();
              return connections.map((connection) => ({
                id: connection.connectionId,
                label: connection.name,
              }));
            },
            resolveConnection: ({ connectionId }) =>
              chatConnectionResolver.resolve({ connectionId }),
            enforceSpendCap: ({ principal, connectionId, connection }) =>
              enforceSpendCap({
                db,
                integrationId: connectionId,
                principal,
                cap: connection.spendCap,
              }),
            recordSpend: ({ principal, connectionId, model, usage }) =>
              recordSpend({ db, integrationId: connectionId, principal, model, usage }),
            enforceToolBudget: ({ principal }) => enforceToolBudget({ db, principal }),
            principalOf: async (userId) => {
              const enriched = await clients.auth.enrichUserPrincipal({ userId });
              if (!enriched) return;
              return {
                type: "user",
                id: enriched.id,
                name: enriched.name,
                roles: enriched.roles,
                accessRules: enriched.accessRules,
                teamIds: enriched.teamIds,
              };
            },
            rpcClientAsUser,
            recordToolCall: async ({ principal, toolName, input, ok, error }) => {
              if (principal.type !== "user") return;
              const auditPrincipal = { kind: "user", id: principal.id } as const;
              const argsHash = hashToolArgs(input);
              await (ok
                ? store.recordExecuted({
                    principal: auditPrincipal,
                    transport: "automation",
                    toolName,
                    argsHash,
                  })
                : store.recordFailed({
                    principal: auditPrincipal,
                    transport: "automation",
                    toolName,
                    effect: "read",
                    argsHash,
                    error: error ?? "unknown error",
                  }));
            },
          }),
        );
        const chatService = createChatService({
          resolver,
          proposeApply,
          conversations,
          memoryStore,
          systemAccessResolver,
          skillResolver,
          connections: chatConnectionResolver,
          guidance,
          recordExecuted: async ({
            principal,
            conversationId,
            toolName,
            argsHash,
          }) => {
            await store.recordExecuted({
              principal,
              transport: "chat",
              conversationId,
              toolName,
              argsHash,
            });
          },
          db,
          logger,
          internalUrl,
          redactInput,
          turns: chatStreams,
        });
        rpc.registerHttpHandler({
          handler: createChatRequestHandler({
            chatService,
            auth,
            streams: chatStreams,
          }),
          path: "/chat",
        }
        );

        // Background sweep: flip expired `proposed` rows to `expired`, keeping
        // them as audit history (§13.4). This is purely audit hygiene — the
        // apply path rejects an expired token even if the row is still
        // `proposed`, so correctness never depends on the sweep. Runs on every
        // pod against shared Postgres; the UPDATE is idempotent so concurrent
        // sweeps are harmless. `unref()` so it never holds the process open.
        sweepTimer = setInterval(() => {
          void store
            .expireStaleProposals()
            .catch((error: unknown) =>
              logger.warn(
                `[ai-backend] proposal sweep failed: ${String(error)}`,
              ),
            );
        }, PROPOSAL_SWEEP_INTERVAL_MS);
        sweepTimer.unref?.();

        logger.debug(
          `🤖 AI Backend init complete with ${countLabel({ count: registry.getTools().length, singular: "tool" })}; MCP endpoint at /api/ai/mcp`,
        );
      },
      // Every plugin has now run init and registered its router, so the contract
      // map is complete: project every procedure with `ai` exposure into the
      // registry, then validate the guidance sections against the full tool set.
      // Later contract changes (a plugin installed or removed at runtime)
      // re-run the same reconciliation.
      afterPluginsReady: async ({ logger, contractRegistry, onHook }) => {
        // A deleted system takes its `system`-scoped memories with it. The
        // `core.resource.deleted` hook fires once per cluster (durable); the
        // delete is idempotent, so a retried delivery is safe. Auto-unsubscribed
        // when this plugin is uninstalled.
        onHook({
          hook: coreHooks.resourceDeleted,
          listener: createResourceDeletedListener({
            deleteForSystem: async ({ systemId }) =>
              (await memoryStoreRef?.deleteForSystem({ systemId })) ?? 0,
            logger,
          }),
          options: {
            mode: "work-queue",
            workerGroup: "ai-system-deleted-memories",
            staleAfterSeconds: "never",
          },
        });
        const reconcile = (): void => {
          const report = contractSync?.sync();
          // Production behavior is to LOG a broken guidance section (the
          // contributing plugin's tests assert it); a bad section must never
          // take the platform down.
          for (const problem of guidance.validate()) {
            logger.error(
              `[ai-backend] guidance section ${problem.sectionId} has an ${problem.kind}: "${problem.reference}"`,
            );
          }
          if (report) {
            logger.debug(
              `AI Backend projected ${report.registered.length} tool(s) from plugin contracts (${registry.getTools().length} total)`,
            );
          }
        };
        reconcile();
        contractRegistry.onChange(reconcile);
      },
    });
  },
});

// ─── Re-exports (public backend surface) ────────────────────────────────
export {
  createSystemAccessResolver,
  createScopedSystemAccessResolver,
} from "./system-access-resolver";
export type {
  SystemAccessResolver,
  ScopedSystemAccessResolver,
} from "./system-access-resolver";
export { createAiToolRegistry, type AiToolRegistry } from "./tool-registry";
export {
  createAiToolResolver,
  isToolAllowed,
  principalSatisfiesRules,
  type AiToolResolver,
} from "./resolver";
export {
  buildProjectedTool,
  collectContractExposures,
  deriveTeamGate,
  type AiToolExposure,
  type ProjectedToolSpec,
} from "./projection";
export {
  createContractToolSync,
  type ContractToolSync,
  type ContractToolSyncReport,
} from "./contract-tools";
export {
  executeTool,
  createBearerToolExecutor,
  createPrincipalRpcClients,
  ToolExecutionError,
  type ExecuteToolArgs,
  type ToolExecutionResult,
  type ToolExecutionErrorCode,
  type PrincipalRpcClients,
} from "./tool-executor";
export { validateToolInput, type ToolInputValidation } from "./tool-input";
export { MAX_TOOL_RESULT_CHARS } from "./chat/result-clamp.logic";
export {
  createGuidanceRegistry,
  renderGuidanceSections,
  type GuidanceRegistry,
  type GuidanceProblem,
  type ResolvedGuidanceSection,
} from "./guidance";
export {
  createFindToolsTool,
  FIND_TOOLS_TOOL_NAME,
} from "./tools/find-tools";
export { rankTools } from "./tools/rank-tools";
export { createAgentRunner, type AgentRunnerModelFns } from "./agent-runner";
export { serializeTool, serializeTools } from "./serializer";
export {
  createOpenAiCompatibleProvider,
  OpenAiCompatibleConnectionSchema,
} from "./openai-provider";
export {
  createProposeApplyService,
  ProposeApplyError,
  type ProposeApplyService,
  type ProposeApplyErrorCode,
  type ProposeResult,
  type ApplyResult,
  type ProposalDescription,
} from "./propose-apply/service";
export {
  createAiToolCallStore,
  PROPOSAL_TTL_MS,
  type AiToolCallStore,
  type AuditPrincipal,
} from "./propose-apply/store";
export {
  formatProposalToken,
  parseProposalToken,
  generateProposalNonce,
  nonceMatches,
} from "./propose-apply/token";
export { hashToolArgs } from "./propose-apply/args-hash";
// Automation + health-check AI tools now live in their owning plugins
// (@checkstack/automation-backend / @checkstack/healthcheck-backend), registered
// via aiToolExtensionPoint, not in ai-backend's public surface.
export { buildCompositeTools } from "./tools/composite-tools";
// Capability catalog tools are now per-plugin (healthcheck-backend /
// automation-backend), registered via aiToolExtensionPoint.
// The capability-summary + field-diff helpers now live in @checkstack/ai-common
// (pure, shareable). Import them from there.
export {
  aiToolCalls,
  aiConversations,
  aiMessages,
} from "./schema";
export {
  createAiConversationStore,
  type AiConversationStore,
  type AiMessageRole,
} from "./chat/conversation-store";
export {
  createChatService,
  buildChatToolCallbacks,
  toModelMessages,
  type ChatService,
  type ChatConnectionResolver,
  type ChatRecordExecuted,
  type ChatTurnInput,
  type ChatDecisionInput,
} from "./chat/chat-service";
export { createChatRequestHandler } from "./chat/chat-handler";
export {
  buildLanguageModel,
  resolveModelId,
} from "./chat/llm-provider";
export {
  checkToolBudget,
  enforceToolBudget,
  ToolBudgetExceededError,
  TOOL_BUDGET_MAX_CALLS,
  TOOL_BUDGET_WINDOW_MS,
} from "./rate-limit/tool-budget";
export {
  checkSpendCap,
  enforceSpendCap,
  recordSpend,
  SpendCapExceededError,
  type SpendCheckResult,
  type SpendUsageInput,
} from "./rate-limit/spend-ledger";
export {
  scrubContent,
  scrubModelMessages,
  REDACTED,
} from "./chat/scrub-content";
export { aiSpend } from "./schema";
