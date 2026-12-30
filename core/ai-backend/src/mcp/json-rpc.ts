import { z } from "zod";

/**
 * The JSON-RPC envelope of the Streamable HTTP transport: which messages get an
 * answer, and what a body that is no message gets.
 */

const IdSchema = z.union([z.string(), z.number()]);

const RequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: IdSchema.optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** What a client sends back for a request of the server. */
const ResponseSchema = z
  .object({
    jsonrpc: z.literal("2.0"),
    id: IdSchema.nullable(),
    result: z.unknown().optional(),
    error: z.unknown().optional(),
  })
  .refine((message) => "result" in message || "error" in message);

export type McpRequest = z.infer<typeof RequestSchema> & {
  id: string | number;
};

/** The protocol version that removed batching (a client names it in a header). */
const UNBATCHED_PROTOCOL_VERSION = "2025-06-18";
const MAX_BATCH_MESSAGES = 50;
const INVALID_REQUEST = -32_600;

const invalid = (message: string) => ({
  jsonrpc: "2.0",
  id: null,
  error: { code: INVALID_REQUEST, message: `Invalid Request: ${message}` },
});

const accepted = () => new Response(null, { status: 202 });

/**
 * The answer to one message, or undefined where none is due: a notification (no
 * id) and a client's response. `initialize` may not be part of a batch.
 */
async function answerMessage({
  message,
  batched,
  handle,
}: {
  message: unknown;
  batched: boolean;
  handle: (request: McpRequest) => Promise<Response>;
}): Promise<Response | undefined> {
  const request = RequestSchema.safeParse(message);
  if (request.success) {
    const { id, method } = request.data;
    if (id === undefined) return;
    if (batched && method === "initialize") {
      return Response.json(invalid("initialize cannot be batched"), {
        status: 400,
      });
    }
    return handle({ ...request.data, id });
  }
  if (ResponseSchema.safeParse(message).success) return;
  return Response.json(invalid("not a JSON-RPC 2.0 message"), { status: 400 });
}

/**
 * Answer a parsed POST body. Batches are part of protocol 2025-03-26, which a
 * server has to receive, and which a request without a version header speaks.
 */
export async function handleJsonRpcBody({
  body,
  protocolVersion,
  handle,
}: {
  body: unknown;
  protocolVersion: string | null;
  handle: (request: McpRequest) => Promise<Response>;
}): Promise<Response> {
  if (!Array.isArray(body)) {
    return (
      (await answerMessage({ message: body, batched: false, handle })) ??
      accepted()
    );
  }
  if (protocolVersion === UNBATCHED_PROTOCOL_VERSION) {
    return Response.json(invalid(`protocol ${protocolVersion} has no batches`), {
      status: 400,
    });
  }
  if (body.length === 0 || body.length > MAX_BATCH_MESSAGES) {
    return Response.json(
      invalid(`a batch holds 1 to ${MAX_BATCH_MESSAGES} messages`),
      { status: 400 },
    );
  }
  const answers: unknown[] = [];
  // In order: a later call may depend on what an earlier one wrote.
  for (const message of body) {
    const response = await answerMessage({ message, batched: true, handle });
    if (response) answers.push(await response.json());
  }
  return answers.length > 0 ? Response.json(answers) : accepted();
}
