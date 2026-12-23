import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect } from "bun:test";
import { createServiceRef } from "@checkstack/backend-api";
import type { PluginMetadata } from "@checkstack/common";
import { ServiceRegistry } from "./service-registry";

const metadata: PluginMetadata = testPluginMetadata({ pluginId: "core" });

describe("ServiceRegistry resolution precedence", () => {
  it("resolves a factory before a plain instance for the same ref", async () => {
    const ref = createServiceRef<string>({ plugin: { pluginId: "test" }, id: "svc" });
    const registry = new ServiceRegistry();
    registry.register(ref, "instance");
    registry.registerFactory(ref, () => "factory");
    // get() tries factories first — this is the long-standing behaviour the
    // dev-auth fix relies on (see below).
    expect(await registry.get(ref, metadata)).toBe("factory");
  });

  it("returns the registered instance when no factory exists", async () => {
    const ref = createServiceRef<string>({ plugin: { pluginId: "test" }, id: "svc.instance-only" });
    const registry = new ServiceRegistry();
    registry.register(ref, "instance");
    expect(await registry.get(ref, metadata)).toBe("instance");
  });

  // Regression guard (#251): the CHECKSTACK_DEV_AUTH bypass was dead code on
  // the API path because the production auth FACTORY (registered by
  // `registerCoreServices`) shadowed a dev auth INSTANCE registered via
  // `registerService(coreServices.auth, …)` — `get()` resolves factories
  // before instances, so the dev auth was never returned and every plugin
  // API request 401ed. The fix registers the dev auth as a FACTORY so it
  // wins. This test models that exact wiring on the auth ref.
  it("dev auth registered as a factory overrides a pre-existing production auth factory", async () => {
    const authRef = createServiceRef<{ kind: string }>({ plugin: { pluginId: "checkstack" }, id: "auth" });
    const registry = new ServiceRegistry();

    // Production setup: real auth registered as a factory.
    const prodAuth = { kind: "production" };
    registry.registerFactory(authRef, () => prodAuth);

    // Sanity: before the dev override, get() returns the production factory.
    expect((await registry.get(authRef, metadata)).kind).toBe("production");

    // Dev path: register dev auth as a factory (NOT a plain instance).
    const devAuth = { kind: "dev" };
    registry.registerFactory(authRef, () => devAuth);

    // The dev auth must now be what get() returns.
    expect((await registry.get(authRef, metadata)).kind).toBe("dev");
  });

  it("the last provision by the platform wins, instance or factory", async () => {
    const authRef = createServiceRef<{ kind: string }>({ plugin: { pluginId: "checkstack" }, id: "auth.legacy" });
    const registry = new ServiceRegistry();
    registry.registerFactory(authRef, () => ({ kind: "production" }));
    registry.register(authRef, { kind: "dev" });
    expect((await registry.get(authRef, metadata)).kind).toBe("dev");
  });
});

describe("ServiceRegistry ownership", () => {
  const ref = createServiceRef<{ v: string }>({ plugin: { pluginId: "acme" }, id: "store" });

  it("never lets a plugin replace a service of the platform", () => {
    const registry = new ServiceRegistry();
    const auth = createServiceRef<{ v: string }>({ plugin: { pluginId: "core" }, id: "auth" });
    registry.register(auth, { v: "real" });
    expect(() => registry.register(auth, { v: "evil" }, { owner: "acme" })).toThrow(
      "Service 'core.auth' is already provided by the platform, so plugin 'acme' cannot provide it too.",
    );
  });

  it("names both plugins when two provide one service", async () => {
    const registry = new ServiceRegistry();
    registry.register(ref, { v: "one" }, { owner: "acme" });
    expect(() =>
      registry.registerFactory(ref, () => ({ v: "two" }), { owner: "other" }),
    ).toThrow(/acme\.store.*plugin 'acme'.*plugin 'other'/);
    expect(await registry.get(ref, metadata)).toEqual({ v: "one" });
  });

  it("frees the services of a plugin that left", () => {
    const registry = new ServiceRegistry();
    registry.register(ref, { v: "one" }, { owner: "acme" });
    expect(registry.unregisterByOwner({ owner: "acme" })).toEqual(["acme.store"]);
    expect(registry.has(ref)).toBe(false);
    registry.register(ref, { v: "two" }, { owner: "acme" });
  });

  it("says which plugin a missing service belongs to and what to do", async () => {
    await expect(new ServiceRegistry().get(ref, { pluginId: "weather" })).rejects.toThrow(
      /Service 'acme\.store' not found for plugin 'weather'.*install that plugin.*registerInit/,
    );
  });
});
