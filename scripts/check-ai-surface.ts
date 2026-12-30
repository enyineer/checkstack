#!/usr/bin/env bun
/**
 * Whole-surface AI tool drift guard (CI).
 *
 * `check-ai-exposure` proves every contract procedure DECLARES its AI exposure.
 * This guard builds the REAL tool set the platform serves to chat, MCP and the
 * headless agent, and fails on anything a model would trip over:
 *
 *  - contract-projected tools (reads AND generated mutation tools with their
 *    dry-run `preview`): synced from every contract exactly as ai-backend does
 *    at boot (`createContractToolSync`), with the default
 *    `<pluginId>.<procedureKey>` alias of every projected and `handTool`
 *    procedure resolving, and every `preview.current` pointing at a real read
 *    procedure of its contract;
 *  - hand-authored tools and guidance: every plugin's own factories are
 *    instantiated (services stubbed - only names, descriptions and schemas are
 *    read) and registered through the production extension-point wiring;
 *  - provider-safe, unique tool names, and no alias shadowing a real tool;
 *  - every `{{tool:...}}` placeholder in tool descriptions, guidance and the
 *    chat / headless / MCP prompts resolves, and no prose names a tool as bare
 *    dotted text;
 *  - every `handTool` target is a registered hand-authored tool;
 *  - no tool name from the recorded baseline (`scripts/fixtures/ai-tool-names.json`)
 *    disappears, changes effect or re-points an alias (tool names are persisted in
 *    AI memories, skills and conversations; `--update-tool-names` re-records);
 *  - every `aiTools` name in a settings descriptor resolves to a real tool;
 *  - every tool input converts with `toInputJsonSchema` (the serializer MCP and
 *    chat use) to a JSON OBJECT schema and every output schema converts;
 *  - no tool description claims who approves a write (that is chat-only and
 *    belongs in the chat prompt sections).
 *
 * Root scripts import workspace code via relative SOURCE paths. Exit 0 = clean,
 * 1 = problems. Run: `bun run check:ai-surface`.
 */

import { Glob } from "bun";
import { toInputJsonSchema, toJsonSchema } from "../core/common/src/schema-utils.ts";
import { resolveText } from "../core/common/src/text.ts";
import {
  type PluginMetadata,
  type SettingsPageDescriptor,
} from "../core/common/src/index.ts";
import { isSettingsPageDescriptor } from "../core/common/src/settings.ts";
import {
  aiGuidanceExtensionPoint,
  aiToolExtensionPoint,
} from "../core/ai-backend-api/src/extension-points.ts";
import { contributionHandle } from "../core/backend-api/src/contribution.ts";
import { createAiToolRegistry } from "../core/ai-backend/src/tool-registry.ts";
import type { RegisteredAiTool } from "../core/ai-backend-api/src/tool.ts";
import { createContractToolSync } from "../core/ai-backend/src/contract-tools.ts";
import {
  collectContractExposures,
  collectNamedResourceTypes,
  resourceHints,
} from "../core/ai-backend/src/projection.ts";
import { classifyField } from "../core/ai-backend/src/preview-names.ts";
import { createGuidanceRegistry } from "../core/ai-backend/src/guidance.ts";
import { PLATFORM_GUIDANCE_SECTIONS } from "../core/ai-backend/src/platform-guidance.ts";
import {
  createGuidanceExtensionPoint,
  createRegistryExtensionPoints,
} from "../core/ai-backend/src/registry-wiring.ts";
import { buildCompositeTools } from "../core/ai-backend/src/tools/composite-tools.ts";
import { createMemoryTools } from "../core/ai-backend/src/tools/memory-tools.ts";
import { createFindToolsTool } from "../core/ai-backend/src/tools/find-tools.ts";
import {
  GENERIC_PROMPT_SECTIONS,
  type PromptSection,
} from "../core/ai-backend/src/prompt-sections.ts";
import {
  buildChatSystemPrompt,
  buildHeadlessSystemPrompt,
  CHAT_PROMPT_SECTIONS,
  HEADLESS_PROMPT_SECTIONS,
} from "../core/ai-backend/src/chat/system-prompt.ts";
import { buildMcpInstructions } from "../core/ai-backend/src/mcp/instructions.ts";
import {
  CALL_TOOL_NAME,
  CALL_WRITE_TOOL_NAME,
  GET_GUIDANCE_TOOL_NAME,
} from "../core/ai-backend/src/mcp/meta-tools.ts";
import { pluginMetadata as aiMetadata } from "../core/ai-common/src/plugin-metadata.ts";
import { pluginMetadata as dashboardsMetadata } from "../core/dashboards-common/src/plugin-metadata.ts";
import { createBuildingBlocksRegistry } from "../core/dashboards-backend/src/building-blocks.ts";
import { createGetBuildingBlocksTool } from "../core/dashboards-backend/src/ai/building-blocks-tool.ts";
import { createDashboardsProposeTool } from "../core/dashboards-backend/src/ai/propose-tool.ts";
import { createInspectDashboardTool } from "../core/dashboards-backend/src/ai/inspect-tool.ts";
import { buildDashboardsGuidance } from "../core/dashboards-backend/src/ai/guidance.ts";
import { pluginMetadata as statusPageMetadata } from "../core/status-page-common/src/plugin-metadata.ts";
import { createWidgetTypeRegistry } from "../core/status-page-backend/src/widget-registry.ts";
import { createStatusPageProposeTool } from "../core/status-page-backend/src/ai/propose-tool.ts";
import { buildStatusPageGuidance } from "../core/status-page-backend/src/ai/guidance.ts";
import { pluginMetadata as embedMetadata } from "../core/embed-common/src/plugin-metadata.ts";
import { buildEmbedGuidance } from "../core/embed-backend/src/ai/guidance.ts";
import { pluginMetadata as backstageMetadata } from "../plugins/backstage-common/src/plugin-metadata.ts";
import { buildBackstageGuidance } from "../plugins/backstage-backend/src/ai/guidance.ts";
import { pluginMetadata as telemetryMetadata } from "../core/telemetry-common/src/plugin-metadata.ts";
import { buildTelemetryGuidance } from "../core/telemetry-backend/src/ai-guidance.ts";
import { pluginMetadata as tracestreamMetadata } from "../core/tracestream-common/src/plugin-metadata.ts";
import { buildTracestreamGuidance } from "../core/tracestream-backend/src/ai-guidance.ts";
import { buildCatalogGuidance } from "../core/catalog-backend/src/ai/guidance.ts";
import { pluginMetadata as catalogMetadata } from "../core/catalog-common/src/plugin-metadata.ts";
import { pluginMetadata as automationMetadata } from "../core/automation-common/src/plugin-metadata.ts";
import { pluginMetadata as healthcheckMetadata } from "../core/healthcheck-common/src/plugin-metadata.ts";
import { pluginMetadata as logstreamMetadata } from "../core/logstream-common/src/plugin-metadata.ts";
import { pluginMetadata as metricstreamMetadata } from "../core/metricstream-common/src/plugin-metadata.ts";
import { buildMetricstreamGuidance } from "../core/metricstream-backend/src/ai/guidance.ts";
import { pluginMetadata as anomalyMetadata } from "../core/anomaly-common/src/plugin-metadata.ts";
import { buildAnomalyGuidance } from "../core/anomaly-backend/src/ai/guidance.ts";
import { pluginMetadata as gitopsMetadata } from "../core/gitops-common/src/plugin-metadata.ts";
import { buildGitopsGuidance } from "../core/gitops-backend/src/ai/guidance.ts";
import {
  buildAutomationAiTools,
  buildAutomationGuidance,
} from "../core/automation-backend/src/ai/register-ai-tools.ts";
import {
  buildHealthcheckAiTools,
  buildHealthcheckGuidance,
} from "../core/healthcheck-backend/src/ai/register-ai-tools.ts";
import { createSetPatternMutedTool } from "../core/logstream-backend/src/ai/set-pattern-muted-tool.ts";
import { buildLogstreamGuidance } from "../core/logstream-backend/src/ai/guidance.ts";
import { pluginMetadata as triageMetadata } from "../core/triage-common/src/plugin-metadata.ts";
import { buildTriageGuidance } from "../core/triage-backend/src/guidance.ts";
import { pluginMetadata as problemsMetadata } from "../core/problems-common/src/plugin-metadata.ts";
import { buildProblemsGuidance } from "../core/problems-backend/src/guidance.ts";
import { pluginMetadata as notificationMetadata } from "../core/notification-common/src/plugin-metadata.ts";
import { buildNotificationGuidance } from "../core/notification-backend/src/guidance.ts";
import { createProposeTeamChannelTool } from "../core/notification-backend/src/team-channel-propose-tool.ts";
import { pluginMetadata as navigationMetadata } from "../core/navigation-common/src/plugin-metadata.ts";
import { buildNavigationGuidance } from "../core/navigation-backend/src/ai/guidance.ts";
import { pluginMetadata as authMetadata } from "../core/auth-common/src/plugin-metadata.ts";
import { pluginMetadata as apiDocsMetadata } from "../core/api-docs-common/src/plugin-metadata.ts";
import { buildApiDocsGuidance } from "../core/api-docs-backend/src/guidance.ts";
import { pluginMetadata as voiceMetadata } from "../core/voice-common/src/plugin-metadata.ts";
import { buildCallFlowGuidance } from "../core/voice-backend/src/ai-guidance.ts";
import { pluginMetadata as tipsMetadata } from "../core/tips-common/src/plugin-metadata.ts";
import { buildTourGuidance } from "../core/tips-backend/src/ai/guidance.ts";
import { buildAuthGuidance } from "../core/auth-backend/src/ai/guidance.ts";
import { createProposeRoleTool } from "../core/auth-backend/src/ai/propose-role-tool.ts";
import {
  checkAliases,
  checkApprovalClaims,
  checkCardIdFields,
  checkBareToolReferences,
  checkCoveredSources,
  checkDefaultAliases,
  checkPlaceholders,
  checkProviderSafeNames,
  checkReservedNames,
  checkSettingsAiTools,
  checkInstructionsLength,
  checkSchemaDescriptions,
  checkToolSchemas,
  checkToolTitles,
  checkToolNameStability,
  buildToolNameSnapshot,
  ToolNameSnapshotSchema,
  formatProblems,
  problemsFromSyncReport,
  type AliasExpectation,
  type SurfaceProblem,
  type SurfaceText,
} from "./check-ai-surface.logic.ts";

const TOOL_NAMES_FIXTURE = "scripts/fixtures/ai-tool-names.json";

const CONTRACT_GLOBS = [
  "core/*-common/src/rpc-contract.ts",
  "plugins/*-common/src/rpc-contract.ts",
];

/** Settings descriptors (`defineSettingsPage` exports of `*-common`). */
const SETTINGS_GLOBS = [
  "core/*-common/src/settings.ts",
  "plugins/*-common/src/settings.ts",
];

async function loadSettingsPages(): Promise<{
  pages: SettingsPageDescriptor[];
  problems: SurfaceProblem[];
}> {
  const pages: SettingsPageDescriptor[] = [];
  const problems: SurfaceProblem[] = [];
  for (const pattern of SETTINGS_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) {
      try {
        const mod = (await import(`../${file}`)) as Record<string, unknown>;
        for (const exported of Object.values(mod)) {
          if (isSettingsPageDescriptor(exported)) pages.push(exported);
        }
      } catch (error) {
        problems.push({
          kind: "registration",
          subject: file,
          message: `settings descriptor could not be imported: ${(error as Error).message.split("\n")[0]}`,
        });
      }
    }
  }
  return { pages, problems };
}

/**
 * Backend packages that register hand-authored AI tools or guidance, and are
 * instantiated below. A package that starts registering either must be added
 * here AND wired into `registerHandAuthored`, or `checkCoveredSources` fails.
 */
const HAND_AUTHORED_SOURCES = new Set([
  "catalog-backend",
  "automation-backend",
  "healthcheck-backend",
  "logstream-backend",
  "dashboards-backend",
  "metricstream-backend",
  "triage-backend",
  "problems-backend",
  "notification-backend",
  "navigation-backend",
  "anomaly-backend",
  "auth-backend",
  "gitops-backend",
  "api-docs-backend",
  "tips-backend",
  "status-page-backend",
  "telemetry-backend",
  "tracestream-backend",
  "embed-backend",
  "backstage-backend",
  "voice-backend",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasProcedureMeta(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const orpc = value["~orpc"];
  return isRecord(orpc) && isRecord(orpc.meta);
}

/** The top-level procedures of every contract export of one `rpc-contract.ts`. */
function topLevelProcedures(mod: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const exported of Object.values(mod)) {
    if (!isRecord(exported)) continue;
    for (const [key, value] of Object.entries(exported)) {
      if (hasProcedureMeta(value) && !(key in merged)) merged[key] = value;
    }
  }
  return merged;
}

/** Plugin id from `core/<name>-common/...`, via its `plugin-metadata.ts`. */
async function pluginIdFor(file: string): Promise<string> {
  const metadataFile = file.replace("rpc-contract.ts", "plugin-metadata.ts");
  try {
    const mod = (await import(`../${metadataFile}`)) as {
      pluginMetadata?: { pluginId?: string };
    };
    if (mod.pluginMetadata?.pluginId) return mod.pluginMetadata.pluginId;
  } catch {
    // fall through to the directory name
  }
  return /\/([^/]+)-common\//.exec(file)?.[1] ?? file;
}

async function loadContracts(): Promise<{
  contracts: Map<string, unknown>;
  problems: SurfaceProblem[];
}> {
  const files: string[] = [];
  for (const pattern of CONTRACT_GLOBS) {
    for await (const file of new Glob(pattern).scan(".")) files.push(file);
  }
  files.sort();
  const contracts = new Map<string, unknown>();
  const problems: SurfaceProblem[] = [];
  for (const file of files) {
    try {
      const mod = (await import(`../${file}`)) as Record<string, unknown>;
      const procedures = topLevelProcedures(mod);
      if (Object.keys(procedures).length === 0) continue;
      contracts.set(await pluginIdFor(file), procedures);
    } catch (error) {
      problems.push({
        kind: "registration",
        subject: file,
        message: `contract could not be imported: ${(error as Error).message.split("\n")[0]}`,
      });
    }
  }
  return { contracts, problems };
}

/** Stub of a service a factory needs only to be CONSTRUCTED (never called). */
function stub<T>(): T {
  return {} as unknown as T;
}

/**
 * Register every plugin's hand-authored tools and guidance through the same
 * extension-point wiring production uses (`registerTool` qualifies the name).
 */
function registerHandAuthored({
  registry,
  guidance,
  problems,
}: {
  registry: ReturnType<typeof createAiToolRegistry>;
  guidance: ReturnType<typeof createGuidanceRegistry>;
  problems: SurfaceProblem[];
}): void {
  const { toolExtensionPoint } = createRegistryExtensionPoints({ registry });
  const guidanceFactory = createGuidanceExtensionPoint({ guidance });

  const registerTools = ({
    tools,
    metadata,
  }: {
    tools: readonly RegisteredAiTool[];
    metadata: PluginMetadata;
  }): void => {
    for (const tool of tools) {
      try {
        contributionHandle({
          point: aiToolExtensionPoint,
          handle: toolExtensionPoint({ plugin: metadata }),
          plugin: metadata,
        }).register(tool);
      } catch (error) {
        problems.push({
          kind: "registration",
          subject: `${metadata.pluginId}.${tool.id}`,
          message: (error as Error).message,
        });
      }
    }
  };

  // ai-backend's own tools. Only names, descriptions and schemas are read, so
  // the services the factories close over are stubs.
  registerTools({ tools: buildCompositeTools(), metadata: aiMetadata });
  registerTools({
    tools: createMemoryTools({
      store: stub<Parameters<typeof createMemoryTools>[0]["store"]>(),
      resolver: stub<Parameters<typeof createMemoryTools>[0]["resolver"]>(),
    }),
    metadata: aiMetadata,
  });
  registerTools({
    tools: [createFindToolsTool({ getCandidates: () => [] })],
    metadata: aiMetadata,
  });

  // Plugins that own hand-authored tools.
  registerTools({
    tools: buildAutomationAiTools(),
    metadata: automationMetadata,
  });
  registerTools({
    tools: buildHealthcheckAiTools(),
    metadata: healthcheckMetadata,
  });
  registerTools({
    tools: [createSetPatternMutedTool()],
    metadata: logstreamMetadata,
  });
  registerTools({
    tools: [createProposeRoleTool()],
    metadata: authMetadata,
  });
  registerTools({
    tools: [
      createProposeTeamChannelTool({
        teamChannels: stub<Parameters<typeof createProposeTeamChannelTool>[0]["teamChannels"]>(),
      }),
    ],
    metadata: notificationMetadata,
  });
  const dashboardBlocks = createBuildingBlocksRegistry();
  registerTools({
    tools: [
      createGetBuildingBlocksTool({ registry: dashboardBlocks }),
      createDashboardsProposeTool({ registry: dashboardBlocks }),
      createInspectDashboardTool({ baseUrl: () => "http://localhost:3000" }),
    ],
    metadata: dashboardsMetadata,
  });
  registerTools({
    tools: [
      createStatusPageProposeTool({
        registry: createWidgetTypeRegistry(),
        isSlugTaken: async () => false,
      }),
    ],
    metadata: statusPageMetadata,
  });

  // Guidance owned by the plugins.
  for (const [sections, metadata] of [
    [buildHealthcheckGuidance(), healthcheckMetadata],
    [buildAutomationGuidance(), automationMetadata],
    [buildDashboardsGuidance(), dashboardsMetadata],
    [buildCatalogGuidance(), catalogMetadata],
    [buildMetricstreamGuidance(), metricstreamMetadata],
    [buildLogstreamGuidance(), logstreamMetadata],
    [buildTriageGuidance(), triageMetadata],
    [buildProblemsGuidance(), problemsMetadata],
    [buildNotificationGuidance(), notificationMetadata],
    [buildNavigationGuidance(), navigationMetadata],
    [buildAuthGuidance(), authMetadata],
    [buildAnomalyGuidance(), anomalyMetadata],
    [buildGitopsGuidance(), gitopsMetadata],
    [buildApiDocsGuidance(), apiDocsMetadata],
    [buildCallFlowGuidance(), voiceMetadata],
    [buildTourGuidance(), tipsMetadata],
    [buildStatusPageGuidance(), statusPageMetadata],
    [buildEmbedGuidance(), embedMetadata],
    [buildBackstageGuidance(), backstageMetadata],
    [buildTelemetryGuidance(), telemetryMetadata],
    [buildTracestreamGuidance(), tracestreamMetadata],
  ] as const) {
    for (const section of sections) {
      try {
        contributionHandle({
          point: aiGuidanceExtensionPoint,
          handle: guidanceFactory({ plugin: metadata }),
          plugin: metadata,
        }).register(section);
      } catch (error) {
        problems.push({
          kind: "registration",
          subject: `guidance ${metadata.pluginId}.${section.id}`,
          message: (error as Error).message,
        });
      }
    }
  }
}

/** Backend packages whose source registers AI tools or guidance. */
async function findRegisteringPackages(): Promise<string[]> {
  const found = new Set<string>();
  for (const pattern of [
    "core/*-backend/src/**/*.ts",
    "plugins/*-backend/src/**/*.ts",
  ]) {
    for await (const file of new Glob(pattern).scan(".")) {
      if (file.endsWith(".test.ts") || file.includes("/generated/")) continue;
      const pkg = /^(?:core|plugins)\/([^/]+)\//.exec(file)?.[1];
      // ai-backend DEFINES the extension points; it is instantiated above.
      if (!pkg || pkg === "ai-backend") continue;
      const text = await Bun.file(file).text();
      const registersTool =
        text.includes("aiToolExtensionPoint") && text.includes("register(");
      const registersGuidance =
        text.includes("aiGuidanceExtensionPoint") && text.includes("register(");
      if (registersTool || registersGuidance) found.add(pkg);
    }
  }
  return [...found].toSorted();
}

/** Prose sections: every referenced tool name and placeholder must resolve. */
function promptSectionTexts({
  label,
  sections,
}: {
  label: string;
  sections: readonly PromptSection[];
}): SurfaceText[] {
  return sections.map((section) => ({
    source: `${label} section ${section.id}`,
    text: section.body,
  }));
}

/**
 * The REAL tool set the platform serves: every hand-authored tool, then the
 * contract projection. Shared with the display-name guard
 * (`scripts/display-name-required.test.ts`).
 */
export async function buildRealToolSet({
  problems,
}: {
  problems: SurfaceProblem[];
}) {
  const registry = createAiToolRegistry();
  const guidance = createGuidanceRegistry({
    resolveName: (name) => registry.resolveName(name),
  });
  // ai-backend's own platform guidance (settings, secrets), as in its init.
  for (const section of PLATFORM_GUIDANCE_SECTIONS) {
    guidance.register(section);
  }
  registerHandAuthored({ registry, guidance, problems });
  const handAuthored = registry.getTools();
  const handAuthoredCount = handAuthored.length;

  const { contracts, problems: contractProblems } = await loadContracts();
  problems.push(...contractProblems);
  const sync = createContractToolSync({
    registry,
    getContracts: () => contracts,
  });
  const report = sync.sync();
  problems.push(...problemsFromSyncReport({ report }));
  return { registry, guidance, contracts, handAuthored, handAuthoredCount, report };
}

async function main(): Promise<void> {
  const problems: SurfaceProblem[] = [];

  // 1. Real tool set: hand-authored first, then the contract projection.
  const { registry, guidance, contracts, handAuthored, handAuthoredCount, report } =
    await buildRealToolSet({ problems });

  const tools = registry.getTools();
  const toolNames = new Set(tools.map((tool) => tool.id));
  const resolveName = (name: string) => registry.resolveName(name);

  // Every id a hand-authored write tool takes must be nameable on its card.
  const resourceTypes = collectNamedResourceTypes({ contracts });
  problems.push(
    ...checkCardIdFields({
      tools: handAuthored
        .filter((tool) => tool.effect !== "read")
        .map((tool) => {
          const [pluginId = "", procedureKey = ""] = tool.id.split(/[._]/);
          const context = {
            pluginId,
            procedureKey,
            names: tool.names,
            hints: resourceHints({ schema: tool.input }),
            targets: new Map<string, string>(),
            resourceTypes,
          };
          return {
            name: tool.id,
            inputSchema: toJsonSchema(tool.input, { io: "input" }),
            isUnnamed: (path: string) => {
              const spec = tool.names?.[path];
              if (spec && "resourceFrom" in spec) return false;
              const naming = classifyField({ path, sibling: () => {}, context });
              return naming?.kind === "unclassified";
            },
          };
        }),
    }),
  );

  // Tool names and aliases are stored in AI memories, skills and conversations,
  // so none may disappear or change meaning. `--update-tool-names` re-records
  // the baseline (additions only are expected; review any removal).
  const snapshot = buildToolNameSnapshot({
    tools,
    aliases: registry.listAliases(),
  });
  if (process.argv.includes("--update-tool-names")) {
    await Bun.write(TOOL_NAMES_FIXTURE, `${JSON.stringify(snapshot, null, 2)}\n`);
    console.log(`Recorded ${Object.keys(snapshot.tools).length} tool names.`);
  } else if (await Bun.file(TOOL_NAMES_FIXTURE).exists()) {
    problems.push(
      ...checkToolNameStability({
        baseline: ToolNameSnapshotSchema.parse(
          await Bun.file(TOOL_NAMES_FIXTURE).json(),
        ),
        current: snapshot,
      }),
    );
  }

  // Settings descriptors name AI tools (`aiTools`); each must be real.
  const { pages: settingsPages, problems: settingsProblems } =
    await loadSettingsPages();

  // 2. Names and aliases.
  problems.push(
    ...settingsProblems,
    ...checkSettingsAiTools({ pages: settingsPages, resolveName }),
    ...checkProviderSafeNames({ names: tools.map((tool) => tool.id) }),
    ...checkToolTitles({
      tools: tools.map((tool) => ({
        name: tool.id,
        title: resolveText(tool.label),
      })),
    }),
    ...checkAliases({ aliases: registry.listAliases(), toolNames }),
    ...checkReservedNames({
      names: [
        ...tools.map((tool) => tool.id),
        ...registry.listAliases().keys(),
      ],
      reserved: [GET_GUIDANCE_TOOL_NAME, CALL_TOOL_NAME, CALL_WRITE_TOOL_NAME],
    }),
  );
  const collected = collectContractExposures({ contracts });
  const expectations: AliasExpectation[] = [
    ...collected.projections.map((spec) => ({
      alias: `${spec.pluginId}.${spec.procedureKey}`,
    })),
    ...collected.handTools.map((declaration) => ({
      alias: `${declaration.pluginId}.${declaration.procedureKey}`,
      expectedTarget: resolveName(declaration.handTool),
    })),
  ];
  problems.push(...checkDefaultAliases({ expectations, resolveName }));

  // 3. Prose: tool descriptions, guidance, prompts.
  const placeholderTexts: SurfaceText[] = [
    ...guidance.getSections().map((section) => ({
      source: `guidance ${section.id}`,
      text: section.body,
    })),
    ...promptSectionTexts({ label: "generic prompt", sections: GENERIC_PROMPT_SECTIONS }),
    ...promptSectionTexts({ label: "chat prompt", sections: CHAT_PROMPT_SECTIONS }),
    ...promptSectionTexts({ label: "headless prompt", sections: HEADLESS_PROMPT_SECTIONS }),
  ];
  problems.push(
    ...checkPlaceholders({ texts: placeholderTexts, resolveName }),
    ...problemsFromGuidance(guidance.validate()),
  );

  // Tool names that prompt sections gate on must exist.
  for (const [label, sections] of [
    ["generic prompt", GENERIC_PROMPT_SECTIONS],
    ["chat prompt", CHAT_PROMPT_SECTIONS],
    ["headless prompt", HEADLESS_PROMPT_SECTIONS],
  ] as const) {
    for (const section of sections) {
      for (const toolName of section.tools ?? []) {
        if (resolveName(toolName) === undefined) {
          problems.push({
            kind: "unresolved-placeholder",
            subject: `${label} section ${section.id}`,
            message: `gates on tool "${toolName}", which is not registered`,
          });
        }
      }
    }
  }

  // The prompts as the model receives them, with every tool available. A
  // recording resolver catches placeholders in any builder-internal text.
  const unresolvedInBuilders = new Set<string>();
  const recordingResolve = (name: string): string | undefined => {
    const resolved = resolveName(name);
    if (resolved === undefined) unresolvedInBuilders.add(name);
    return resolved;
  };
  const availableNames = new Set(toolNames);
  const rendered: SurfaceText[] = [];
  for (const mode of ["approve", "auto", "readonly"] as const) {
    rendered.push({
      source: `chat system prompt (${mode})`,
      text: buildChatSystemPrompt({
        mode: mode as Parameters<typeof buildChatSystemPrompt>[0]["mode"],
        availableNames,
        resolveToolName: recordingResolve,
      }),
    });
  }
  rendered.push({
    source: "headless system prompt",
    text: buildHeadlessSystemPrompt({
      availableNames,
      resolveToolName: recordingResolve,
    }),
  });
  const guidanceForPrincipal = guidance.buildGuidanceSections({
    principalTools: tools,
  });
  for (const writeTools of ["all", "non-destructive", "none"] as const) {
    for (const toolset of ["full", "compact"] as const) {
      const text = buildMcpInstructions({
        availableNames,
        guidanceSections: guidanceForPrincipal,
        resolveName: recordingResolve,
        writeTools,
        toolset,
      });
      const source = `MCP instructions (writeTools ${writeTools}, toolset ${toolset})`;
      rendered.push({ source, text });
      problems.push(...checkInstructionsLength({ source, text }));
    }
  }
  for (const name of unresolvedInBuilders) {
    problems.push({
      kind: "unresolved-placeholder",
      subject: "rendered prompts",
      message: `{{tool:${name}}} does not resolve to any registered tool or alias`,
    });
  }
  problems.push(
    ...checkApprovalClaims({
      texts: tools.map((tool) => ({
        source: `tool ${tool.id}`,
        text: tool.description,
      })),
    }),
    ...checkBareToolReferences({
      texts: [
        ...tools.map((tool) => ({
          source: `tool ${tool.id}`,
          text: tool.description,
        })),
        ...rendered,
      ],
      resolveName,
    }),
  );

  // 4. Schemas, converted with the serializer MCP and chat use.
  const schemaTools = tools.map((tool) => ({
    name: tool.id,
    input: tool.input,
    output: tool.output,
  }));
  problems.push(
    ...checkToolSchemas({ tools: schemaTools, toInputJsonSchema, toJsonSchema }),
    ...checkSchemaDescriptions({
      tools: schemaTools,
      toInputJsonSchema,
      toJsonSchema,
      resolveName,
    }),
    // 5. The guard itself must know every registering package.
    ...checkCoveredSources({
      found: await findRegisteringPackages(),
      covered: HAND_AUTHORED_SOURCES,
    }),
  );

  if (problems.length === 0) {
    console.log(
      `AI tool surface is consistent (${tools.length} tools: ${handAuthoredCount} hand-authored, ${report.registered.length} projected; ` +
        `${registry.listAliases().size} aliases, ${guidance.getSections().length} guidance sections, ${rendered.length} rendered prompts, ${settingsPages.length} settings pages).`,
    );
    return;
  }
  console.error(
    `Found ${problems.length} AI tool surface problem(s):${formatProblems({ problems })}`,
  );
  process.exit(1);
}

function problemsFromGuidance(
  problems: ReturnType<ReturnType<typeof createGuidanceRegistry>["validate"]>,
): SurfaceProblem[] {
  return problems.map(
    (problem): SurfaceProblem => ({
      kind: "unresolved-placeholder",
      subject: `guidance ${problem.sectionId}`,
      message:
        problem.kind === "unknown-tool"
          ? `gates on tool "${problem.reference}", which is not registered`
          : `{{tool:${problem.reference}}} does not resolve to any registered tool or alias`,
    }),
  );
}

if (import.meta.main) {
  await main();
}
