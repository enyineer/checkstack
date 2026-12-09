import { z } from "zod";
import { createClientDefinition, proc } from "@checkstack/common";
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
  toolCallId: z.string(),
  expiresAt: z.coerce.date(),
});
export type AiProposal = z.infer<typeof AiProposalSchema>;

/**
 * A selectable AI integration for the chat picker (Phase 4, §14.6). Carries
 * only non-secret model UX metadata — NEVER the apiKey.
 */
export const AiChatIntegrationSchema = z.object({
  /** Qualified connection id. */
  connectionId: z.string(),
  name: z.string(),
  /** The connection's default model id (the picker defaults to this). */
  defaultModel: z.string(),
  /** Optional allowlist constraining the model picker. */
  availableModels: z.array(z.string()).optional(),
});
export type AiChatIntegration = z.infer<typeof AiChatIntegrationSchema>;

/** A chat conversation summary (Phase 4). Never carries a secret. */
export const AiConversationSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  integrationId: z.string().nullable(),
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
  id: z.string(),
  scope: z.enum(["user", "system"]),
  systemId: z.string().nullable(),
  recallHint: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  /** When true, this memory is prepended to the system prompt every turn. */
  alwaysInject: z.boolean(),
  savedAt: z.coerce.date(),
});
export type AiMemory = z.infer<typeof AiMemorySchema>;

/** A persisted chat message (Phase 4). */
export const AiMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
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
    ai: {
      exclude:
        "Admin introspection of the tool registry. Agents discover the tools they may call through ai.findTools, which is scoped to the calling principal.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.toolsManage],
  }).output(z.object({ tools: z.array(AiToolDescriptorSchema) })),

  /**
   * Step 1 of the two-step mutating-tool flow: run the tool's dry-run and
   * return a proposal token. NEVER mutates. Per-tool authorization is enforced
   * by the propose/apply service against the tool's `requiredAccessRules`.
   */
  proposeTool: proc({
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
    .output(z.object({ toolCallId: z.string(), result: z.unknown() })),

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
    ai: {
      exclude:
        "Lists the AI provider connections for the chat UI model picker. An agent already runs on a configured connection and has nothing to choose.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  }).output(z.object({ integrations: z.array(AiChatIntegrationSchema) })),

  listConversations: proc({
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
        })
        .optional(),
    )
    .output(z.object({ conversations: z.array(AiConversationSchema) })),

  createConversation: proc({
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
        integrationId: z.string().min(1).max(200).optional(),
        model: z.string().min(1).max(200).optional(),
        permissionMode: AiPermissionModeSchema.optional(),
      }),
    )
    .output(AiConversationSchema),

  getConversation: proc({
    ai: {
      exclude:
        "Chat UI state: returns a persisted transcript, including tool-call parts that are not meant to be fed back to a model as tool output.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ id: z.string().min(1).max(200) }))
    .output(
      z.object({
        conversation: AiConversationSchema,
        messages: z.array(AiMessageSchema),
      }),
    ),

  updateConversation: proc({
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
        id: z.string().min(1).max(200),
        title: z.string().max(200).optional(),
        model: z.string().min(1).max(200).optional(),
        permissionMode: AiPermissionModeSchema.optional(),
      }),
    )
    .output(AiConversationSchema),

  /**
   * SOFT-DELETE a conversation: the user-facing "Delete" action ARCHIVES the
   * chat (stamps `archivedAt`) so the row + transcript are retained for later
   * abuse introspection while disappearing from the sidebar. Owner-scoped
   * server-side, gated identically to the other conversation mutations.
   */
  archiveConversation: proc({
    ai: {
      exclude:
        "Chat UI state: archives an operator conversation from the sidebar. Not something an agent does on the operator's behalf.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ id: z.string().min(1).max(200) }))
    .output(z.object({ archived: z.boolean() })),

  deleteConversation: proc({
    ai: {
      exclude:
        "Chat UI state: removes an operator conversation. Not something an agent does on the operator's behalf.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.chatUse],
  })
    .input(z.object({ id: z.string().min(1).max(200) }))
    .output(z.object({ deleted: z.boolean() })),

  /**
   * List the saved memories the caller may see: their own `user` memories plus
   * `system` memories for systems they can read (the handler applies the
   * per-system access resolver). Powers the Memories settings page and the
   * system-detail memory card (pass `systemId` to scope to one system).
   */
  listMemories: proc({
    ai: {
      effect: "read",
      description:
        "List the saved memories you can see: your own preferences plus memories about systems you can read, optionally narrowed to one system with systemId. Returns each memory's id, scope, recallHint, content and whether it is always injected into the prompt. Use {{tool:ai.searchMemory}} to recall memories relevant to a topic; use this to review or audit everything that is saved.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.memoryRead],
  })
    .input(
      z
        .object({
          systemId: z
            .string()
            .min(1)
            .max(200)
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
    ai: { coveredBy: "ai.deleteMemory" },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.memoryManage],
  })
    .input(z.object({ id: z.string().min(1).max(200) }))
    .output(z.object({ deleted: z.boolean() })),

  /**
   * Toggle whether a memory is always injected into the system prompt (an
   * always-apply preference) vs recalled on demand. The model proposes the
   * initial value; this lets the operator change it. Authorized like delete.
   */
  setMemoryAlwaysInject: proc({
    ai: {
      effect: "mutate",
      description:
        "Change whether a saved memory is always injected into the system prompt (an always-apply preference such as tone or formatting) or only recalled on demand. Find the memory id with {{tool:ai.listMemories}} or {{tool:ai.searchMemory}}. Needs the same permission as deleting the memory.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.memoryManage],
  })
    .input(
      z.object({
        id: z.string().min(1).max(200).describe("Id of the memory."),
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
      effect: "read",
      description:
        "List the AI skills (reusable prompt templates) you can use: built-in skills plus the global skills operators published. Optionally narrow by target surface. Returns each skill's id, name, description and prompt.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [aiAccess.skillRead],
  })
    .input(z.object({ target: AiSkillTargetSchema.optional() }).optional())
    .output(z.object({ skills: z.array(AiSkillSchema) })),

  /** Publish a new global user skill. Gated by the dedicated create permission. */
  createSkill: proc({
    ai: {
      effect: "mutate",
      description:
        "Publish a new global skill, a reusable prompt template that appears in the chat skill picker and the AI analyze action. Check {{tool:ai.listSkills}} first so you do not duplicate an existing one.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.skillCreate],
  })
    .input(CreateSkillInputSchema)
    .output(AiSkillSchema),

  /** Edit an existing user skill (author only; builtins are immutable). */
  updateSkill: proc({
    ai: {
      effect: "mutate",
      description:
        "Edit a skill you authored, by id. Built-in skills cannot be changed. Find the id with {{tool:ai.listSkills}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.skillManage],
  })
    .input(UpdateSkillInputSchema)
    .output(AiSkillSchema),

  /** Delete a user skill (author only; builtins cannot be deleted). */
  deleteSkill: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a skill you authored, by id. This cannot be undone and built-in skills cannot be deleted. Find the id with {{tool:ai.listSkills}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [aiAccess.skillManage],
  })
    .input(z.object({ id: z.string().min(1).max(200) }))
    .output(z.object({ deleted: z.boolean() })),
};

export type AiContract = typeof aiContract;

/**
 * Client definition for typed cross-plugin / frontend access to the AI
 * contract.
 */
export const aiClientDefinition = createClientDefinition(
  aiContract,
  pluginMetadata,
);

/** Conventional `*Api` alias for frontend `usePluginClient(AiApi)` usage. */
export const AiApi = aiClientDefinition;
