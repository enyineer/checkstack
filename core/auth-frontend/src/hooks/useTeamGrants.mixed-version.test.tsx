import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render, waitFor } from "@testing-library/react";
import {
  ApiProvider,
  ApiRegistryBuilder,
  OrpcQueryProvider,
  rpcApiRef,
  type RpcApi,
} from "@checkstack/frontend-api";
import { AppQueryClient } from "@checkstack/frontend-api/host";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  defineResource,
  evaluateGate,
  proc,
  type GatePrincipal,
  type TeamGrantTypes,
} from "@checkstack/common";
import { z } from "zod";
import { useTeamGrants } from "./useTeamGrants";

/**
 * Rolling upgrade: the browser and the server are not always the same release.
 * `myTeamGrantTypes` is new, so a NEW frontend can talk to an OLD backend that
 * has never heard of it (a 404), and an OLD frontend to a NEW backend.
 *
 * - New frontend, old backend: the answer is final (a 404 is an answer), nobody
 *   waits for ever, and nobody is admitted on the strength of a team they cannot
 *   prove: a team member is refused, a holder of a global rule is still admitted.
 * - Old frontend, new backend: see `core/auth-common/src/access-facts.compat.test.ts`.
 */
function renderGrants({ call }: { call: () => Promise<unknown> }) {
  const seen: { current?: ReturnType<typeof useTeamGrants> } = {};
  function Probe() {
    seen.current = useTeamGrants({ enabled: true });
    return null;
  }
  const client = {
    auth: { myTeamGrantTypes: call },
  };
  const rpc: RpcApi = {
    client,
    forPlugin: () => {
      throw new Error("not used");
    },
  };
  render(
    <QueryClientProvider client={new AppQueryClient()}>
      <ApiProvider registry={new ApiRegistryBuilder().register(rpcApiRef, rpc).build()}>
        <OrpcQueryProvider>
          <Probe />
        </OrpcQueryProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return seen;
}

const principalWith = ({
  accessRules,
  teamGrants,
}: {
  accessRules: string[];
  teamGrants: TeamGrantTypes;
}): GatePrincipal => ({
  isAuthenticated: true,
  accessRules,
  isInAnyTeam: true,
  managesAnyTeam: false,
  teamGrants,
});

const widget = defineResource({
  plugin: { pluginId: "demo" },
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: { read: { description: "r" }, manage: { description: "m" } },
});
const updateWidget = proc({
  userType: "authenticated",
  operationType: "mutation",
  access: [widget.rules.manage],
  instanceAccess: { by: "id", idParam: "id" },
  ai: { exclude: "Test fixture." },
  docs: { summary: "Fixture" },
})
  .input(z.object({ id: z.string() }))
  .output(z.string());
const MANAGE_WIDGETS = { procedure: updateWidget };
/** The wire answer of a backend that has no such procedure (a 404). */
const notFound = () =>
  Object.assign(new Error("Not Found"), { status: 404, code: "NOT_FOUND" });

describe("a new frontend against a backend that has no myTeamGrantTypes", () => {
  it("settles on 'no team grants' instead of loading for ever", async () => {
    let asked = 0;
    const seen = renderGrants({
      call: async () => {
        asked += 1;
        throw notFound();
      },
    });
    await waitFor(() => expect(seen.current?.loading).toBe(false));
    // A 404 is an answer: asked once, not retried, no "cannot reach the server" notice.
    expect(asked).toBe(1);
    expect(seen.current?.failure).toBeUndefined();
    expect(seen.current?.grants.manage.size).toBe(0);
    expect(seen.current?.grants.read.size).toBe(0);
  });

  it("refuses a team member, still admits a global rule holder", async () => {
    const seen = renderGrants({
      call: async () => {
        throw notFound();
      },
    });
    await waitFor(() => expect(seen.current?.loading).toBe(false));
    const grants = seen.current!.grants;
    expect(
      evaluateGate({
        gate: MANAGE_WIDGETS,
        principal: principalWith({ accessRules: [], teamGrants: grants }),
      }),
    ).toBe(false);
    expect(
      evaluateGate({
        gate: MANAGE_WIDGETS,
        principal: principalWith({
          accessRules: [widget.rules.manage.qualifiedId],
          teamGrants: grants,
        }),
      }),
    ).toBe(true);
  });
});

describe("a new frontend against a backend that has it", () => {
  it("admits the team member the answer names", async () => {
    const seen = renderGrants({
      call: async () => ({
        read: [widget.type],
        operate: [widget.type],
        manage: [widget.type],
        create: [],
      }),
    });
    await waitFor(() => expect(seen.current?.loading).toBe(false));
    expect(
      evaluateGate({
        gate: MANAGE_WIDGETS,
        principal: principalWith({ accessRules: [], teamGrants: seen.current!.grants }),
      }),
    ).toBe(true);
  });
});
