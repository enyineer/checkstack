import { z } from "zod";
import type { AuthService } from "@checkstack/backend-api";
import { extractErrorMessage, isRuleGranted } from "@checkstack/common";
import { aiAccess, ChatPageContextSchema } from "@checkstack/ai-common";
import type { ChatService } from "./chat-service";
import type { ActiveChatStreams } from "./active-streams";
import { forwardableAuthHeadersFrom } from "@checkstack/backend-api";

/** Body of a streaming chat turn POST (a new user message). */
const ChatTurnBodySchema = z.object({
  conversationId: z.string(),
  connectionId: z.string(),
  model: z.string().optional(),
  message: z.string().min(1),
  /** Browser IANA timezone, used to resolve bare times the operator types. */
  timeZone: z.string().optional(),
  /** Optional active skill (reusable prompt) for this turn. */
  skillId: z.string().optional(),
  /** What the operator is looking at (sent by the Assistant panel). */
  pageContext: ChatPageContextSchema.optional(),
  /** "Try again" after a failure: the same question, stored only once. */
  retry: z.boolean().optional(),
});

/**
 * Body of a post-confirm-card decision POST: the operator applied or declined a
 * proposal and we stream the model's acknowledgment. The actual apply runs
 * separately via `applyTool`; this only carries the proposal token + decision.
 */
const ChatDecisionBodySchema = z.object({
  conversationId: z.string(),
  connectionId: z.string(),
  model: z.string().optional(),
  decision: z.object({
    token: z.string().min(1),
    kind: z.enum(["apply", "decline"]),
  }),
  /** Browser IANA timezone, used to resolve bare times the operator types. */
  timeZone: z.string().optional(),
});

/** A /chat POST is either a new user turn or a confirm-card decision turn. */
const ChatRequestBodySchema = z.union([
  ChatTurnBodySchema,
  ChatDecisionBodySchema,
]);

/**
 * Raw HTTP handler for the streaming chat turn, mounted at /api/ai/chat. SSE
 * streaming requires a raw handler (oRPC does not stream), so authentication is
 * done here via the platform auth strategy — the SAME principal resolution as
 * every other request. The resolved principal must be a logged-in RealUser
 * (chat is RealUser-only); the credential never crosses to the browser.
 */
export function createChatRequestHandler({
  chatService,
  auth,
  streams,
}: {
  chatService: ChatService;
  auth: AuthService;
  /**
   * Tracks the streaming responses so a graceful shutdown can end them with a
   * "server restarting, resume" notice instead of cutting them off.
   */
  streams?: ActiveChatStreams;
}): (req: Request) => Promise<Response> {
  const track = (response: Response): Response =>
    streams ? streams.track(response) : response;
  return async function handleChatRequest(req: Request): Promise<Response> {
    if (req.method !== "POST") {
      return new Response(null, { status: 405 });
    }

    const principal = await auth.authenticate(req);
    if (!principal) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (principal.type !== "user") {
      // Applications/services use MCP, not the in-app chat.
      return Response.json(
        { error: "AI chat is available to logged-in users only." },
        { status: 403 },
      );
    }

    if (principal.credential?.kind === "oauth-token") {
      // A connected app is bounded by what the user granted it, per tool, over
      // MCP. The in-app chat is the user's own.
      return Response.json(
        { error: "Connected apps use the MCP server, not the AI chat." },
        { status: 403 },
      );
    }

    // The same evaluation a contract procedure makes (the chat is a raw
    // handler, so no procedure does it for us).
    if (
      !isRuleGranted({
        granted: principal.accessRules ?? [],
        rule: aiAccess.chatUse.qualifiedId,
      })
    ) {
      return Response.json(
        { error: "You need permission to use the AI chat." },
        { status: 403 },
      );
    }

    let body: z.infer<typeof ChatRequestBodySchema>;
    try {
      const parsed = ChatRequestBodySchema.safeParse(await req.json());
      if (!parsed.success) {
        return Response.json(
          { error: `Invalid request: ${parsed.error.message}` },
          { status: 400 },
        );
      }
      body = parsed.data;
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400 });
    }

    const forwardHeaders = forwardableAuthHeadersFrom(req.headers);
    try {
      // A decision turn (operator applied/declined a confirm card) vs a normal
      // user message turn. The union narrows on the presence of `decision`.
      if ("decision" in body) {
        return track(
          await chatService.streamDecision({
            principal,
            conversationId: body.conversationId,
            connectionId: body.connectionId,
            model: body.model,
            forwardHeaders,
            token: body.decision.token,
            decision: body.decision.kind,
            timeZone: body.timeZone,
          }),
        );
      }
      const turn = await chatService.streamTurn({
        principal,
        conversationId: body.conversationId,
        connectionId: body.connectionId,
        model: body.model,
        forwardHeaders,
        userText: body.message,
        timeZone: body.timeZone,
        skillId: body.skillId,
        pageContext: body.pageContext,
        retry: body.retry,
      });
      return track(turn);
    } catch (error) {
      return Response.json(
        { error: extractErrorMessage(error, "Chat turn failed.") },
        { status: 500 },
      );
    }
  };
}
