import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import React, { useState } from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  ApiProvider,
  ApiRegistryBuilder,
  accessApiRef,
  type AccessApi,
} from "@checkstack/frontend-api";
import type { GatePrincipal } from "@checkstack/common";
import { HomeRoute } from "./HomeRoute";

afterEach(() => cleanup());

const principal: GatePrincipal = {
  isAuthenticated: false,
  accessRules: [],
  isInAnyTeam: false,
  managesAnyTeam: false,
  manageableTypes: new Set<string>(),
};

/** The host's hook-free stub (registered before the auth plugin loads). */
const stub = {
  useGatePrincipal: () => ({ loading: false, principal }),
} as Partial<AccessApi> as AccessApi;

/** The real AccessApi calls hooks; this one calls three, one an effect. */
const real = {
  useGatePrincipal: () => {
    const [loading] = useState(false);
    React.useMemo(() => loading, [loading]);
    React.useEffect(() => {}, [loading]);
    return { loading, principal };
  },
} as Partial<AccessApi> as AccessApi;

function Harness({ api }: { api: AccessApi }) {
  const registry = new ApiRegistryBuilder().register(accessApiRef, api).build();
  return (
    <ApiProvider registry={registry}>
      <HomeRoute pluginsInitializing={false} />
    </ApiProvider>
  );
}

describe("HomeRoute", () => {
  it("survives the AccessApi swap from the stub to the real one", () => {
    // Regression: on a fresh install `/` rendered Home with the stub, the
    // auth plugin then swapped in the real AccessApi, and the changed hook
    // order crashed the whole shell ("Cannot read properties of undefined
    // (reading 'length')"), so onboarding was never reached.
    const errors = spyOn(console, "error");
    const view = render(<Harness api={stub} />);
    act(() => {
      view.rerender(<Harness api={real} />);
    });
    const hookErrors = errors.mock.calls.filter(
      (call) =>
        String(call[0]).includes("order of Hooks") ||
        String(call[0]).includes("more hooks"),
    );
    errors.mockRestore();
    expect(hookErrors).toEqual([]);
  });
});
