import { describe, expect, it } from "bun:test";
import { ORPCError } from "@orpc/server";
import {
  AuthenticationUnavailableError,
  authenticateRequest,
  authenticationUnavailableResponse,
} from "./request-authentication";

const request = new Request("http://localhost/api/problems/v1/listProblems");

function authenticate({ fail }: { fail: unknown }) {
  const errors: string[] = [];
  const result = authenticateRequest({
    request,
    authenticator: {
      validate: async () => {
        throw fail;
      },
    },
    logger: { error: (message: string) => void errors.push(message) },
  });
  return { result, errors };
}

describe("authenticateRequest", () => {
  it("does not call a person signed out because the database did not answer", async () => {
    const { result, errors } = authenticate({
      fail: new Error("Connection terminated due to connection timeout"),
    });
    await expect(result).rejects.toBeInstanceOf(AuthenticationUnavailableError);
    expect(errors).toHaveLength(1);
  });

  it("treats a server fault reported by Better Auth the same way", async () => {
    const { result } = authenticate({ fail: Object.assign(new Error("no session"), { statusCode: 500 }) });
    await expect(result).rejects.toBeInstanceOf(AuthenticationUnavailableError);
  });

  it("answers nobody for a credential that is refused or malformed", async () => {
    for (const fail of [
      Object.assign(new Error("session is gone"), { statusCode: 401 }),
      new ORPCError("UNAUTHORIZED"),
      // Postgres: invalid input syntax, e.g. an id that is no uuid.
      Object.assign(new Error("invalid input syntax"), { code: "22P02" }),
    ]) {
      expect(await authenticate({ fail }).result).toBeUndefined();
    }
  });

  it("answers nobody while no plugin authenticates people", async () => {
    expect(
      await authenticateRequest({ request, authenticator: undefined, logger: { error: () => {} } }),
    ).toBeUndefined();
  });
});

describe("authenticationUnavailableResponse", () => {
  const error = new AuthenticationUnavailableError({ cause: new Error("x") });

  it("is a 503 in the shape the caller's protocol expects", async () => {
    const rpc = authenticationUnavailableResponse({ error, pathname: "/api/a/v1/b" });
    expect(rpc?.status).toBe(503);
    expect(await rpc?.json()).toMatchObject({ json: { code: "SERVICE_UNAVAILABLE", status: 503 } });
    const rest = authenticationUnavailableResponse({ error, pathname: "/rest/a/v1/b" });
    expect(await rest?.json()).toMatchObject({ code: "SERVICE_UNAVAILABLE", status: 503 });
  });

  it("leaves other errors alone", () => {
    expect(authenticationUnavailableResponse({ error: new Error("x"), pathname: "/api" })).toBeUndefined();
  });
});
