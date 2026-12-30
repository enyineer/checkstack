import { z } from "zod";
import {
  createClientDefinition,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { aiAccess } from "./access";
import { AiPermissionModeSchema } from "./permission";
import { pluginMetadata } from "./plugin-metadata";
import { AiToolDescriptorSchema } from "./tool";
import {
  AiSkillSchema,
  AiSkillTargetSchema,
  CreateSkillInputSchema,
  UpdateSkillInputSchema,
} from "./skill";
import { aiMemoryTools } from "./ai-tools";

/**
 * AI platform RPC contract.
 *
 * Phase 1 exposes a single read-only introspection endpoint: `listTools`
 * returns the resolver output for the calling principal (the tools they are
 * allowed to see). Mutating tool flows (propose / apply), conversations, and
 * MCP-client management land in later phases and are intentionally absent here.
 *
 * `listTools` is gated by `ai.tools-manage`. The returned descriptors carry
 * only JSON Schema — never an executor or any `x-secret` value.
 */
/**
 * A proposal returned by `proposeTool`. The `token` is the opaque
 * `propose:<rowId>.<nonce>` consumed by `applyTool` (single-use, 10-min TTL).
 * The `payload` is the validated, ready-to-apply draft (e.g. an automation
 * definition) the confirm card / editor renders. No secret ever appears here.
 */
export const AiProposalSchema = z.object({
  token: z.string(),
  summary: z.string(),
  payload: z.unknown(),
  /** Readable rows of what apply will do (names resolved, labels, the real target). */
  details: z
    .array(
      z.object({
        label: z.string(),
        value: z.string(),
        multiline: z.boolean().optional(),
      }),
    )
    .optional(),
  toolCallId: ResourceIdSchema,
  expiresAt: z.coerce.date(),
});
export type AiProposal = z.infer<typeof AiProposalSchema>;

/**
 * A selectable AI integration for the chat picker (Phase 4, §14.6). Carries
 * only non-secret model UX metadata — NEVER the apiKey.
 */
export const AiChatIntegrationSchema = z.object({
  /** Qualified connection id. */
  connectionId: ResourceIdSchema,
  name: z.string(),
  /** The connection's default model id (the picker defaults to this). */
  defaultModel: z.string(),
  /** Optional allowlist constraining the model picker. */
  availableModels: z.array(z.string()).optional(),
});
export type AiChatIntegration = z.infer<typeof AiChatIntegrationSchema>;

/** A chat conversation summary (Phase 4). Never carries a secret. */
export const AiConversationSchema = z.object({
  id: ResourceIdSchema,
  title: z.string().nullable(),
  integrationId: ResourceIdSchema.nullable(),
  model: z.string().nullable(),
  /**
   * Per-conversation permission mode (Phase 4). Governs the `mutate` tool branch
   * only: `auto` auto-applies mutate proposals server-side; `approve` surfaces a
   * confirm card. Reads always run; destructive always requires human apply.
   */
  permissionMode: AiPermissionModeSchema,
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
export type AiConversation = z.infer<typeof AiConversationSchema>;

/**
 * A saved operator memory (for the human view/delete UI). Never carries a
 * secret (content is scrubbed on the write path). `systemId` is set for the
 * `system` scope only.
 */
export const AiMemorySchema = z.object({
  id: ResourceIdSchema,
  scope: z.enum(["user", "system"]),
  systemId: ResourceIdSchema.nullable(),
  recallHint: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  /** When true, this memory is prepended to the system prompt every turn. */
  alwaysInject: z.boolean(),
  savedAt: z.coerce.date(),
});

/** A persisted chat message (Phase 4). */
export const AiMessageSchema = z.object({
  id: ResourceIdSchema,
  conversationId: ResourceIdSchema,
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.record(z.string(), z.unknown()),
  toolCalls: z.array(z.record(z.string(), z.unknown())).nullable(),
  createdAt: z.coerce.date(),
});
export type AiMessage = z.infer<typeof AiMessageSchema>;

/** Default (and fallback) number of conversations `listConversations` returns. */
export const DEFAULT_CONVERSATION_LIST_LIMIT = 100;

export const aiContract = {
  listTools: proc({
    docs: {
      summary: "List every tool in the AI tool registry (admin introspection)",
      description: "Admin view of the tool registry for the AI settings page. Agents find the tools they may call with `ai.findTools`, which is scoped to the calling principal.",
      notes: [
        "Returns every registered tool regardless of the caller's own access.",
      ],
    },
    ai: {
      exclude:
        "Admin introspection of the tool registry. Agents discover the tools they may call through ai.findTools, which is scoped to the calling principal.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.toolsManage],
  }).output(z.object({ tools: z.array(AiToolDescriptorSchema) })),

  /**
   * The human names of tools, for the chat status line. The frontend sends the
   * tool names it is about to render (a live turn or a stored conversation) and
   * gets back each one's plugin-supplied title. A name the registry no longer
   * knows (a removed tool in an old conversation) is simply absent.
   */
  getToolTitles: proc({
    docs: {
      summary: "Resolve tool names to their human titles",
      notes: [
        "Titles are supplied by the plugin that owns each tool; the platform never derives them from the name.",
        "Unknown names are omitted from `titles`.",
      ],
    },
    ai: {
      exclude:
        "Chat UI helper: labels the tool calls the operator already sees in a conversation. An agent has the tool descriptors, which carry the title.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ names: z.array(z.string().min(1).max(200)).max(200) }))
    .output(z.object({ titles: z.record(z.string(), z.string()) })),

  /**
   * Step 1 of the two-step mutating-tool flow: run the tool's dry-run and
   * return a proposal token. NEVER mutates. Per-tool authorization is enforced
   * by the propose/apply service against the tool's `requiredAccessRules`.
   */
  proposeTool: proc({
    docs: {
      summary: "Dry-run a mutating AI tool and get a single-use proposal token",
      description: "Step 1 of the two-step mutating-tool flow behind the confirmation card: runs the tool's dry run and returns a proposal token. Nothing is written until the token is applied with `applyTool`.",
      notes: [
        "Per-tool authorization is checked against the tool's own required access rules.",
        "The token is single-use and expires.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "AI propose/apply mechanism: it turns a tool call into a confirmation card. Tools propose through the executor, not through this endpoint.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(
      z.object({
        toolName: z.string().min(1).max(200).describe("Name of the tool to propose."),
        input: z.unknown().describe("Input the tool should be called with."),
      }),
    )
    .output(AiProposalSchema),

  /**
   * Step 2: consume a proposal token and commit. Single-use and atomic — a
   * second apply, an expired token, or a tampered nonce is rejected.
   */
  applyTool: proc({
    docs: {
      summary: "Commit a previously proposed AI tool call by its proposal token",
      description: "Step 2 of the two-step mutating-tool flow: consumes a token from `proposeTool` and runs the proposed change. This is what the confirm button on a proposal card calls.",
      sideEffects: [
        "Runs the proposed tool, with all of its own side effects.",
        "Consumes the token atomically.",
      ],
      notes: [
        "A second apply, an expired token or a tampered nonce is rejected.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "AI propose/apply mechanism: it commits a proposal the operator approved. The model never applies its own proposals.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(
      z.object({
        token: z
          .string()
          .min(1)
          .max(500)
          .describe("Proposal token returned by proposeTool."),
      }),
    )
    .output(z.object({ toolCallId: ResourceIdSchema, result: z.unknown() })),

  // ─── Phase 4: chat conversation management ──────────────────────────────
  // The streaming turn itself is a raw HTTP handler at /api/ai/chat (SSE);
  // these RPCs manage the durable conversation list/transcript (shared Postgres
  // — continuable from any pod). All are owner-scoped server-side.

  /**
   * List the AI integrations a chat user may select (§14.6). Gated by
   * `ai.chat.read` (NOT integration-manage), and returns only non-secret model
   * UX metadata so a chat-only user can pick a provider + model.
   */
  listChatIntegrations: proc({
    docs: {
      summary: "List the AI connections a chat user can pick from",
      description: "Returns only non-secret model metadata (provider and model names) for the chat model picker. Gated by the chat use rule, not by integration management.",
    },
    ai: {
      exclude:
        "Lists the AI connections for the chat UI model picker. An agent already runs on a configured connection and has nothing to choose.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  }).output(z.object({ integrations: z.array(AiChatIntegrationSchema) })),

  listConversations: proc({
    docs: {
      summary: "List the caller's own chat conversations, newest first",
      notes: [
        "Owner-scoped: you only ever see your own conversations.",
        "`limit` caps the page size (default 100).",
      ],
    },
    ai: {
      exclude:
        "Chat UI state: the operator's own conversation list. An agent works inside one conversation and does not browse or manage chat history.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(
      z
        .object({
          limit: z
            .number()
            .int()
            .min(1)
            .max(200)
            .default(DEFAULT_CONVERSATION_LIST_LIMIT)
            .describe("Maximum number of conversations, most recently updated first."),
          archived: z
            .boolean()
            .default(false)
            .describe(
              "List the conversations a version before 1.0 archived on delete, instead of the normal ones.",
            ),
        })
        .optional(),
    )
    .output(z.object({ conversations: z.array(AiConversationSchema) })),

  createConversation: proc({
    docs: {
      summary: "Start a new chat conversation for the caller",
      sideEffects: [
        "Creates a conversation owned by the caller.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Chat UI state: starts a new operator conversation. An agent works inside the conversation it was invoked from.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(
      z.object({
        title: z.string().max(200).optional(),
        integrationId: ResourceIdSchema.optional(),
        model: z.string().min(1).max(200).optional(),
        permissionMode: AiPermissionModeSchema.optional(),
      }),
    )
    .output(AiConversationSchema),

  getConversation: proc({
    docs: {
      summary: "Read one of the caller's conversations with its full message transcript",
      notes: [
        "Owner-scoped: another user's conversation reads as not found.",
      ],
    },
    ai: {
      exclude:
        "Chat UI state: returns a persisted transcript, including tool-call parts that are not meant to be fed back to a model as tool output.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(
      z.object({
        conversation: AiConversationSchema,
        messages: z.array(AiMessageSchema),
      }),
    ),

  updateConversation: proc({
    docs: {
      summary: "Rename a conversation or change its model or permission mode",
      sideEffects: [
        "Updates the conversation row only.",
      ],
      notes: [
        "The permission mode governs how the assistant's own tool calls are approved, which is why agents cannot change it.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Chat UI state: renames a conversation or switches its permission mode. A model must not change the permission mode that governs its own tool calls.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(
      z.object({
        id: ResourceIdSchema,
        title: z.string().max(200).optional(),
        model: z.string().min(1).max(200).optional(),
        permissionMode: AiPermissionModeSchema.optional(),
      }),
    )
    .output(AiConversationSchema),

  /** Delete a conversation and its messages. Owner-scoped server-side. */
  deleteConversation: proc({
    docs: {
      summary: "Delete one of the caller's conversations with all its messages",
      sideEffects: [
        "Removes the conversation and its messages. This cannot be undone.",
        "The audit entries of changes made from the conversation stay.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Chat UI state: deletes one of the operator's own chats. Not something an agent does on the operator's behalf.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),

  /** Put a chat that an earlier version only archived back in the list. */
  restoreConversation: proc({
    docs: {
      summary: "Put an archived conversation back in the list",
      notes: [
        "Only versions before 1.0 archived a conversation when it was deleted. List those with `listConversations({ archived: true })`.",
      ],
      idempotent: true,
    },
    ai: {
      exclude:
        "Chat UI state: restores one of the operator's own chats. Not something an agent does on the operator's behalf.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ restored: z.boolean() })),

  /**
   * List the saved memories the caller may see: their own `user` memories plus
   * `system` memories for systems they can read (the handler applies the
   * per-system access resolver). Powers the Memories settings page and the
   * system-detail memory card (pass `systemId` to scope to one system).
   */
  listMemories: proc({
    ai: {
      label: "List memories",
      effect: "read",
      description:
        "List the saved memories you can see: your own preferences plus memories about systems you can read, optionally narrowed to one system with systemId. Returns each memory's id, scope, recallHint, content and whether it is always injected into the prompt. Use {{tool:ai.searchMemory}} to recall memories relevant to a topic; use this to review or audit everything that is saved.",
    },
    userType: "authenticated",
    access: [aiAccess.memoryRead],
  })
    .input(
      z
        .object({
          systemId: ResourceIdSchema
            .optional()
            .describe("Only memories about this system."),
        })
        .optional(),
    )
    .output(z.object({ memories: z.array(AiMemorySchema) })),

  /**
   * Delete a saved memory IF the caller is authorized: owner for a `user`
   * memory, system-manage for a `system` memory.
   */
  deleteMemory: proc({
    docs: {
      summary: "Delete a saved AI memory by id",
      sideEffects: [
        "Removes the memory so it is no longer recalled or injected into prompts.",
      ],
      notes: [
        "Returns `deleted: false` when the id does not exist.",
      ],
      idempotent: true,
    },
    ai: { handTool: aiMemoryTools.deleteMemory },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.memoryManage],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),

  /**
   * Toggle whether a memory is always injected into the system prompt (an
   * always-apply preference) vs recalled on demand. The model proposes the
   * initial value; this lets the operator change it. Authorized like delete.
   */
  setMemoryAlwaysInject: proc({
    ai: {
      label: "Pin memory to every chat",
      effect: "mutate",
      names: {
        id: { noun: "memory", read: { procedure: "listMemories", items: "memories", label: "\"{current.content}\"" } },
      },
      description:
        "Change whether a saved memory is always injected into the system prompt (an always-apply preference such as tone or formatting) or only recalled on demand. Find the memory id with {{tool:ai.listMemories}} or {{tool:ai.searchMemory}}. Needs the same permission as deleting the memory.",
    },
    userType: "authenticated",
    access: [aiAccess.memoryManage],
  })
    .input(
      z.object({
        id: ResourceIdSchema.describe("Id of the memory."),
        alwaysInject: z
          .boolean()
          .describe("true injects the memory into every prompt."),
      }),
    )
    .output(z.object({ updated: z.boolean() })),

  // ─── Skills (reusable prompt templates) ─────────────────────────────────

  /**
   * Every skill the caller can use (builtin + global user skills), optionally
   * filtered to a target surface. Powers the chat / analyze skill pickers and
   * the Skills settings page.
   */
  listSkills: proc({
    ai: {
      label: "List skills",
      effect: "read",
      description:
        "List the AI skills (reusable prompt templates) you can use: built-in skills plus the global skills operators published. Optionally narrow by target surface. Returns each skill's id, name, description and prompt.",
    },
    userType: "authenticated",
    access: [aiAccess.skillRead],
  })
    .input(z.object({ target: AiSkillTargetSchema.optional() }).optional())
    .output(z.object({ skills: z.array(AiSkillSchema) })),

  /** Publish a new global user skill. Gated by the dedicated create permission. */
  createSkill: proc({
    ai: {
      label: "Create skill",
      effect: "mutate",
      description:
        "Publish a new global skill, a reusable prompt template that appears in the chat skill picker and the AI analyze action. Check {{tool:ai.listSkills}} first so you do not duplicate an existing one.",
    },
    userType: "authenticated",
    access: [aiAccess.skillManage],
  })
    .input(CreateSkillInputSchema)
    .output(AiSkillSchema),

  /** Edit an existing user skill (author only; builtins are immutable). */
  updateSkill: proc({
    ai: {
      label: "Update skill",
      effect: "mutate",
      names: {
        id: { noun: "skill", read: { procedure: "listSkills", items: "skills" } },
      },
      description:
        "Edit a skill you authored, by id. Built-in skills cannot be changed. Find the id with {{tool:ai.listSkills}}.",
    },
    userType: "authenticated",
    access: [aiAccess.skillManage],
  })
    .input(UpdateSkillInputSchema)
    .output(AiSkillSchema),

  /** Delete a user skill (author only; builtins cannot be deleted). */
  deleteSkill: proc({
    ai: {
      label: "Delete skill",
      effect: "destructive",
      names: {
        id: { noun: "skill", read: { procedure: "listSkills", items: "skills" } },
      },
      description:
        "Delete a skill you authored, by id. This cannot be undone and built-in skills cannot be deleted. Find the id with {{tool:ai.listSkills}}.",
    },
    userType: "authenticated",
    access: [aiAccess.skillManage],
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ deleted: z.boolean() })),
};

/**
 * Client definition for typed cross-plugin / frontend access to the AI
 * contract.
 */
export const aiClientDefinition = createClientDefinition({ plugin: pluginMetadata, contract: aiContract });

/** Conventional `*Api` alias for frontend `usePluginClient(AiApi)` usage. */
export const AiApi = aiClientDefinition;
