import { z } from "zod";
import {
  qualifyResourceType,
  isAccessRuleSatisfied,
} from "@checkstack/common";
import { credentialCoversRule, type AuthUser } from "@checkstack/backend-api";
import {
  aiAccess,
  aiMemoryTools,
  computeFieldDiff,
  type AiProposalPreview,
  type AiTransport,
} from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import {
  isMemoryVisibleTo,
  type AiMemoryStore,
  type AiMemoryScope,
  type MemoryAuthor,
} from "../memory-store";
import type { ScopedSystemAccessResolver } from "../system-access-resolver";
import { principalGrantedRuleIds } from "../principal-rules";

const MEMORY_READ = aiAccess.memoryRead.qualifiedId;
const MEMORY_MANAGE = aiAccess.memoryManage.qualifiedId;

/**
 * Stable owner id for a memory: a real user or a service-account (application)
 * principal. A bare trusted `service` principal has no identity to own a memory,
 * so memory tools are not for it.
 */
function ownerIdOf(principal: AuthUser): string {
  if (principal.type === "user" || principal.type === "application") {
    return principal.id;
  }
  throw new Error(
    "Memory tools require a user or service-account principal (no owner identity for a trusted service).",
  );
}

/** The serialized shape of a recalled memory returned to the model / UI. */
const MemoryViewSchema = z.object({
  id: z.string(),
  scope: z.enum(["user", "system"]),
  systemId: z.string().nullable(),
  recallHint: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  savedAt: z.string(),
});
type MemoryView = z.infer<typeof MemoryViewSchema>;

function toView(row: {
  id: string;
  scope: AiMemoryScope;
  systemId: string | null;
  recallHint: string;
  content: string;
  tags: string[] | null;
  updatedAt: Date;
}): MemoryView {
  return {
    id: row.id,
    scope: row.scope,
    systemId: row.systemId,
    recallHint: row.recallHint,
    content: row.content,
    tags: row.tags ?? [],
    savedAt: row.updatedAt.toISOString(),
  };
}

/** The most ids one access question may carry (the auth contract's limit). */
const ACCESS_QUERY_SIZE = 500;

/**
 * The systems (from `candidateSystemIds`) the principal may act on at `action`,
 * applying the SAME team/instance grants the catalog's own list endpoints use. A
 * trusted service gets all. A user or application is always answered by the
 * access resolver, also with the platform-wide rule: a private system is closed
 * to everyone outside its teams, and only the resolver knows which are. `resolver` is built from a TRUSTED client (the auth S2S query is
 * `userType: "service"`), so it is injected, not built from the tool's
 * user-scoped client.
 */
export async function accessibleSystems({
  principal,
  resolver,
  candidateSystemIds,
  action,
}: {
  principal: AuthUser;
  resolver: ScopedSystemAccessResolver;
  candidateSystemIds: string[];
  action: "read" | "manage";
}): Promise<Set<string>> {
  if (candidateSystemIds.length === 0) return new Set();
  if (principal.type === "service") return new Set(candidateSystemIds);
  if (principal.type !== "user" && principal.type !== "application") {
    return new Set();
  }
  const rule = resolver.systemAccessRule({ action });
  // An access token uses its user's team roles only for what it was granted.
  if (!credentialCoversRule({ user: principal, rule: rule.qualifiedId })) {
    return new Set();
  }
  const hasGlobalAccess = isAccessRuleSatisfied(
    principalGrantedRuleIds(principal),
    rule,
  );
  const resourceType = qualifyResourceType({
    pluginId: rule.pluginId,
    resource: rule.resource,
  });
  const allowed = new Set<string>();
  for (let at = 0; at < candidateSystemIds.length; at += ACCESS_QUERY_SIZE) {
    const ids = await resolver.accessibleSystemIds({
      userId: principal.id,
      userType: principal.type,
      resourceType,
      systemIds: candidateSystemIds.slice(at, at + ACCESS_QUERY_SIZE),
      action,
      hasGlobalAccess,
    });
    for (const id of ids) allowed.add(id);
  }
  return allowed;
}

const SaveMemoryInputSchema = z
  .object({
    scope: z.enum(["user", "system"]),
    systemId: z.string().optional(),
    recallHint: z
      .string()
      .min(1)
      .describe("What this is + when to recall it, e.g. 'Recall when filing infra Jira tickets'."),
    content: z.string().min(1).describe("The note to remember."),
    tags: z.array(z.string()).optional(),
    alwaysInject: z
      .boolean()
      .optional()
      .describe(
        "Set true for a preference that should always shape how you respond " +
          "(writing style, tone, formatting, defaults) so it applies every turn " +
          "without being recalled. Leave false (default) for a fact to look up " +
          "only when relevant. The operator can change this later.",
      ),
  })
  .refine((v) => v.scope !== "system" || !!v.systemId, {
    message: "systemId is required when scope is 'system'.",
    path: ["systemId"],
  });
type SaveMemoryInput = z.infer<typeof SaveMemoryInputSchema>;

/**
 * The catalog access level a `saveMemory` input needs on its system: `manage`
 * for an always-injected system memory (it shapes every reader's turns),
 * `read` otherwise.
 */
export function requiredSystemAction(
  input: Pick<SaveMemoryInput, "scope" | "alwaysInject">,
): "read" | "manage" {
  return input.scope === "system" && input.alwaysInject === true
    ? "manage"
    : "read";
}

/**
 * Build the three memory tools over a store + a (trusted-client-backed) system
 * access resolver. Registered through `aiToolExtensionPoint` in ai-backend init;
 * offered to the chat assistant and (because the agent runner offers read +
 * mutate and filters `destructive`) to the automation agent for `searchMemory` +
 * `saveMemory`, never `deleteMemory`.
 */
export function createMemoryTools({
  store,
  resolver,
}: {
  store: AiMemoryStore;
  resolver: ScopedSystemAccessResolver;
}): RegisteredAiTool[] {
  // Writing a `system` memory requires read access to that system. Marking it
  // `alwaysInject` requires MANAGE: an always-injected system memory is shown
  // to EVERY reader of that system on every turn, so a read-only user must not
  // be able to plant standing instructions in other operators' conversations.
  async function assertCanWriteSystem({
    input,
    principal,
  }: {
    input: SaveMemoryInput;
    principal: AuthUser;
  }): Promise<void> {
    if (input.scope !== "system" || !input.systemId) return;
    const action = requiredSystemAction(input);
    const allowed = await accessibleSystems({
      principal,
      resolver,
      candidateSystemIds: [input.systemId],
      action,
    });
    if (!allowed.has(input.systemId)) {
      throw new Error(
        action === "manage"
          ? `Not allowed to save an always-applied memory for system ${input.systemId}: that requires manage access to the system. Save it without alwaysInject instead.`
          : `Not allowed to save a memory for system ${input.systemId}: you do not have access to it.`,
      );
    }
  }

  // Which existing memories this save may take over (see `mayReplaceMemory`).
  async function authorOf({
    input,
    principal,
    transport,
  }: {
    input: SaveMemoryInput;
    principal: AuthUser;
    transport: AiTransport | undefined;
  }): Promise<MemoryAuthor> {
    const managed =
      input.scope === "system" && input.systemId
        ? await accessibleSystems({
            principal,
            resolver,
            candidateSystemIds: [input.systemId],
            action: "manage",
          })
        : new Set<string>();
    return {
      managesSystem: managed.size > 0,
      unattended: transport === "automation",
    };
  }

  const searchMemory: RegisteredAiTool<
    { query: string; limit?: number },
    { memories: MemoryView[] }
  > = {
    id: "ai.searchMemory",
    label: "Search memory",
    description:
      "Recall saved memories: operator preferences and policies, and durable facts about a system, " +
      "from earlier conversations. Call this before drafting when prior context might apply. " +
      "Returns each memory's recallHint (what it is and when to use it) and its content.",
    effect: "read",
    core: true,
    input: z.object({
      query: z.string().min(1),
      limit: z.number().int().positive().max(50).optional(),
    }),
    output: z.object({ memories: z.array(MemoryViewSchema) }),
    requiredAccessRules: [MEMORY_READ],
    async execute({ input, principal }) {
      const readable = await accessibleSystems({
        principal,
        resolver,
        candidateSystemIds: await store.systemIdsWithMemories(),
        action: "read",
      });
      const rows = await store.search({
        ownerId: ownerIdOf(principal),
        readableSystemIds: [...readable],
        query: input.query,
        limit: input.limit,
      });
      return { memories: rows.map((row) => toView(row)) };
    },
  };

  const saveMemory: RegisteredAiTool<SaveMemoryInput, { id: string; updated: boolean }> = {
    id: "ai.saveMemory",
    label: "Save a memory",
    description:
      "Save a durable memory so a future conversation benefits. Use it for knowledge that cannot " +
      "be queried live: an operator preference or policy (scope 'user'), or a non-obvious lasting " +
      "fact about one system (scope 'system' plus systemId). Do not save current or transient state " +
      "(health, incidents, metrics); it goes stale, so query it live instead. Search first with " +
      "{{tool:ai.searchMemory}}: saving updates a close existing memory rather than duplicating it. " +
      "Propose at most one per turn, at the end.",
    effect: "mutate",
    input: SaveMemoryInputSchema,
    requiredAccessRules: [MEMORY_MANAGE],
    async dryRun({
      input,
      principal,
      transport,
    }): Promise<AiProposalPreview<SaveMemoryInput>> {
      await assertCanWriteSystem({ input, principal });
      const dup = await store.findDuplicate({
        ownerId: ownerIdOf(principal),
        scope: input.scope,
        systemId: input.systemId,
        recallHint: input.recallHint,
        author: await authorOf({ input, principal, transport }),
      });
      const where = input.scope === "system" ? `system: ${input.systemId}` : "your preferences";
      const alwaysInject = input.alwaysInject ?? dup?.alwaysInject ?? false;
      const apply = alwaysInject
        ? " [always applied]"
        : " [recalled when relevant]";
      return {
        summary: `${dup ? "Update an existing memory" : "Remember"} (${where})${apply}: ${input.recallHint}`,
        payload: input,
        ...(dup
          ? {
              diff: computeFieldDiff({
                before: {
                  recallHint: dup.recallHint,
                  content: dup.content,
                  tags: dup.tags ?? [],
                  alwaysInject: dup.alwaysInject,
                },
                after: {
                  recallHint: input.recallHint,
                  content: input.content,
                  tags: input.tags ?? dup.tags ?? [],
                  alwaysInject,
                },
              }),
            }
          : {}),
      };
    },
    async execute({ input, principal, transport }) {
      await assertCanWriteSystem({ input, principal });
      const { row, updated } = await store.saveOrUpdate({
        ownerId: ownerIdOf(principal),
        scope: input.scope,
        systemId: input.systemId,
        recallHint: input.recallHint,
        content: input.content,
        tags: input.tags,
        alwaysInject: input.alwaysInject,
        author: await authorOf({ input, principal, transport }),
      });
      return { id: row.id, updated };
    },
  };

  const deleteMemory: RegisteredAiTool<{ id: string }, { deleted: boolean }> = {
    id: aiMemoryTools.deleteMemory.id,
    label: "Delete a memory",
    description:
      "Delete a saved memory that is stale or wrong (find its id with {{tool:ai.searchMemory}}). " +
      "Always requires human confirmation. Prefer {{tool:ai.saveMemory}} to supersede a drifting " +
      "memory in place; use this only for memories that should be removed entirely.",
    effect: "destructive",
    input: z.object({ id: z.string() }),
    requiredAccessRules: [MEMORY_MANAGE],
    names: {
      id: { noun: "memory", read: { procedure: "listMemories", items: "memories", label: "\"{current.content}\"" } },
    },
    async dryRun({ input, principal }): Promise<AiProposalPreview<{ id: string }>> {
      const row = await store.findById(input.id);
      if (!row) {
        return {
          summary: `Delete memory ${input.id} (not found — may already be gone)`,
          payload: input,
        };
      }
      // Only reveal the memory's hint in the preview if the caller can see it,
      // so the confirm card can't be used to read a memory you have no access to.
      const readable = await accessibleSystems({
        principal,
        resolver,
        candidateSystemIds: row.systemId ? [row.systemId] : [],
        action: "read",
      });
      const visible = isMemoryVisibleTo(row, {
        ownerId: ownerIdOf(principal),
        readableSystemIds: [...readable],
      });
      return {
        summary: visible
          ? `Delete memory (${row.scope}): ${row.recallHint}`
          : `Delete memory ${input.id}`,
        payload: input,
      };
    },
    async execute({ input, principal }) {
      const row = await store.findById(input.id);
      const manageable = await accessibleSystems({
        principal,
        resolver,
        candidateSystemIds: row?.systemId ? [row.systemId] : [],
        action: "manage",
      });
      const deleted = await store.delete({
        id: input.id,
        ownerId: ownerIdOf(principal),
        manageableSystemIds: [...manageable],
      });
      return { deleted };
    },
  };

  return [searchMemory, saveMemory, deleteMemory];
}
