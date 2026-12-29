import { describe, expect, it, mock } from "bun:test";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { voiceAccess } from "@checkstack/voice-common";
import { createSpeechUploadHandler } from "./upload-route";

const person = {
  type: "user",
  id: "sam",
  accessRules: [voiceAccess.provider.qualifiedId],
} satisfies AuthUser;

const upload = async (user: AuthUser | undefined) => {
  const acceptUpload = mock(async () => ({ stored: true }));
  const handler = createSpeechUploadHandler({
    auth: { authenticate: async () => user } as unknown as AuthService,
    library: { acceptUpload } as never,
    logger: createMockLogger(),
  });
  const response = await handler(
    new Request(`http://localhost/api/voice/speech-upload/piper/${"a".repeat(64)}`, {
      method: "PUT",
      body: "bytes",
    }),
  );
  return { status: response.status, stored: acceptUpload.mock.calls.length };
};

describe("who may upload a voice file", () => {
  it("a caller with the provider rule", async () => {
    expect(await upload(person)).toEqual({ status: 201, stored: 1 });
  });

  it("not a read-only connected app of that caller, and nobody without the rule", async () => {
    expect(
      await upload({
        ...person,
        credential: {
          kind: "oauth-token",
          scopes: [],
          grantedRules: person.accessRules,
          maxEffect: "read",
        },
      }),
    ).toEqual({ status: 403, stored: 0 });
    expect(await upload({ ...person, accessRules: [] })).toEqual({ status: 403, stored: 0 });
    expect(await upload(undefined)).toEqual({ status: 401, stored: 0 });
  });
});
