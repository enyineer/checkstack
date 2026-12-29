import { ORPCError } from "@orpc/server";
import { credentialAllowsEffect, type AuthService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage, isAccessRuleSatisfied } from "@checkstack/common";
import { SPEECH_UPLOAD_ROUTE, voiceAccess } from "@checkstack/voice-common";
import type { SpeechLibraryService } from "./library-service";

const PATH_PATTERN = new RegExp(
  String.raw`${SPEECH_UPLOAD_ROUTE}/([a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)?)/([0-9a-f]{64})$`,
);

const json = (body: unknown, status: number) => Response.json(body, { status });

/** An oRPC error code as the HTTP status a plain route answers. */
const STATUS_OF_CODE: Record<string, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PRECONDITION_FAILED: 412,
  PAYLOAD_TOO_LARGE: 413,
};

/**
 * `PUT /api/voice/speech-upload/<entryId>/<sha256>`: the raw bytes of one pinned
 * file of a speech library entry, for an install without internet access.
 *
 * - Gated on the phone provider manage rule (the same one the install uses).
 * - STREAMED: the body goes into the shared storage, which hashes while writing.
 *   Nothing is buffered here; a wrong checksum or size stores nothing.
 * - Raw route (not oRPC) because oRPC procedures here are JSON only. The host
 *   admits a large body on this path only (`registerHttpHandler` option
 *   `maxBodyBytes`), every other route keeps the 128 MiB default.
 */
export function createSpeechUploadHandler({
  auth,
  library,
  logger,
}: {
  auth: AuthService;
  library: Pick<SpeechLibraryService, "acceptUpload">;
  logger: Logger;
}): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== "PUT")
      return json({ error: "Use PUT with the file as the request body." }, 405);
    let user: Awaited<ReturnType<AuthService["authenticate"]>>;
    try {
      user = await auth.authenticate(req);
    } catch (error) {
      logger.error(
        `Speech upload authentication failed: ${extractErrorMessage(error)}`,
      );
      return json({ error: "Unauthorized" }, 401);
    }
    if (!user) return json({ error: "Unauthorized" }, 401);
    const allowed =
      user.type === "service" ||
      isAccessRuleSatisfied(user.accessRules ?? [], voiceAccess.provider);
    if (!allowed || !credentialAllowsEffect({ user, effect: "mutate" }))
      return json({ error: "You may not manage the voices of calls." }, 403);

    const match = PATH_PATTERN.exec(new URL(req.url).pathname);
    if (!match) return json({ error: "Not found" }, 404);
    const [, entryId, sha256] = match as unknown as [string, string, string];
    if (!req.body) return json({ error: "The request has no body." }, 400);
    const declared = req.headers.get("content-length");
    const contentLength =
      declared === null || declared === "" ? undefined : Number(declared);
    try {
      const result = await library.acceptUpload({
        entryId,
        sha256,
        contentLength:
          contentLength !== undefined && Number.isSafeInteger(contentLength)
            ? contentLength
            : undefined,
        body: req.body,
      });
      return json({ stored: result.stored }, result.stored ? 201 : 200);
    } catch (error) {
      if (error instanceof ORPCError) {
        return json(
          { error: error.message },
          STATUS_OF_CODE[error.code] ?? 400,
        );
      }
      logger.error(`Speech upload failed: ${extractErrorMessage(error)}`);
      return json({ error: "The upload failed. Nothing was stored." }, 500);
    }
  };
}
