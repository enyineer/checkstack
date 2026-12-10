import { describe, expect, it, mock } from "bun:test";
import { foreignResourceType } from "@checkstack/common";
import { call, implement } from "@orpc/server";
import { z } from "zod";
import { autoAuthMiddleware, type RpcContext } from "./rpc";
import { createMockRpcContext } from "./internal-test-context";
import { proc } from "@checkstack/common";

// A procedure that declares `deletes` must drop the deleted object's team
// grants after a SUCCESSFUL handler, whoever called it, and never otherwise.

const contract = {
  remove: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [],
    deletes: { resourceType: foreignResourceType({ qualified: "widget.widget" }), idParam: "id" },
  })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.boolean() })),
  bulk: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [],
    deletes: { resourceType: foreignResourceType({ qualified: "widget.widget" }), resultsKey: "results" },
  })
    .input(z.object({ ids: z.array(z.string()) }))
    .output(
      z.object({
        results: z.array(z.object({ id: z.string(), status: z.string() })),
      }),
    ),
  plain: proc({
    userType: "authenticated",
    ai: { exclude: "Test fixture." },
    docs: { summary: "Test procedure" },
    operationType: "mutation",
    access: [],
  })
    .input(z.object({ id: z.string() }))
    .output(z.object({ ok: z.boolean() })),
};

const contextWith = ({
  user,
}: {
  user: RpcContext["user"];
}): { context: RpcContext; released: ReturnType<typeof mock> } => {
  const base = createMockRpcContext({ user });
  const released = mock(() => Promise.resolve());
  return {
    context: { ...base, auth: { ...base.auth, deleteObjectRelations: released } },
    released,
  };
};

const userCaller = { type: "user" as const, id: "u1", accessRules: [] };
const serviceCaller = { type: "service" as const, pluginId: "other" };

describe("autoAuthMiddleware: deletes releases team grants", () => {
  const remove = implement(contract.remove)
    .$context<RpcContext>()
    .use(autoAuthMiddleware)
    .handler(() => ({ ok: true }));

  it("drops the grants of the deleted id after the handler succeeded", async () => {
    const { context, released } = contextWith({ user: userCaller });
    await call(remove, { id: "w1" }, { context });
    expect(released.mock.calls).toEqual([
      [{ objectType: "widget.widget", objectId: "w1" }],
    ]);
  });

  it("also releases when a service (another plugin) performs the delete", async () => {
    const { context, released } = contextWith({ user: serviceCaller });
    await call(remove, { id: "w2" }, { context });
    expect(released.mock.calls).toEqual([
      [{ objectType: "widget.widget", objectId: "w2" }],
    ]);
  });

  it("does not release when the handler fails", async () => {
    const failing = implement(contract.remove)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => {
        throw new Error("db down");
      });
    const { context, released } = contextWith({ user: userCaller });
    await expect(call(failing, { id: "w3" }, { context })).rejects.toThrow();
    expect(released).not.toHaveBeenCalled();
  });

  it("a bulk delete releases only the ids that really went", async () => {
    const bulk = implement(contract.bulk)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({
        results: [
          { id: "a", status: "deleted" },
          { id: "b", status: "forbidden" },
        ],
      }));
    const { context, released } = contextWith({ user: userCaller });
    await call(bulk, { ids: ["a", "b"] }, { context });
    expect(released.mock.calls).toEqual([
      [{ objectType: "widget.widget", objectId: "a" }],
    ]);
  });

  it("a procedure without `deletes` never touches grants", async () => {
    const plain = implement(contract.plain)
      .$context<RpcContext>()
      .use(autoAuthMiddleware)
      .handler(() => ({ ok: true }));
    const { context, released } = contextWith({ user: userCaller });
    await call(plain, { id: "w4" }, { context });
    expect(released).not.toHaveBeenCalled();
  });
});
