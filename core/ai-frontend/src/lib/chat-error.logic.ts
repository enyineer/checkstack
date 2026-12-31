import { z } from "zod";

const ErrorBodySchema = z.object({ error: z.string().min(1) });

/**
 * The error of a chat request the server refused. The chat endpoint answers
 * `{ "error": "<sentence>" }`: that sentence is the message. Anything else (a
 * proxy's HTML page) keeps only its status, which `userFacingErrorText` turns
 * into words.
 */
export async function chatResponseError({
  response,
}: {
  response: Pick<Response, "status" | "json">;
}): Promise<Error> {
  const body = ErrorBodySchema.safeParse(await response.json().catch(() => {}));
  if (body.success) return new Error(body.data.error);
  return Object.assign(new Error("The assistant did not answer."), { status: response.status });
}
