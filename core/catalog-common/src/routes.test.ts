import { describe, expect, test } from "bun:test";
import {
  catalogConfigureHref,
  catalogCreateEnvironmentHref,
  catalogCreateSystemHref,
  catalogEditEnvironmentHref,
  catalogEditSystemHref,
  catalogLegacyRedirects,
  catalogRoutes,
} from "./routes";

describe("catalog editor routes", () => {
  test("create and edit pages sit under their list in the IA", () => {
    expect(catalogRoutes.routes.createSystem.path).toBe("/new");
    expect(catalogRoutes.routes.createEnvironment.path).toBe("/environments/new");
    expect(catalogRoutes.routes.editEnvironment.path).toBe(
      "/environments/:environmentId",
    );
  });

  test("the New system page, optionally cloning", () => {
    expect(catalogCreateSystemHref()).toBe("/systems/new");
    expect(catalogCreateSystemHref({ cloneFrom: "sys-1" })).toBe(
      "/systems/new?cloneFrom=sys-1",
    );
    // The old create deep link now means the page.
    expect(catalogConfigureHref({ create: true })).toBe("/systems/new");
  });

  test("the management mode, optionally noting the created system", () => {
    expect(catalogConfigureHref()).toBe("/systems?configure=1");
    expect(catalogConfigureHref({ created: "sys-1" })).toBe(
      "/systems?configure=1&created=sys-1",
    );
  });

  test("a system is edited on its Settings tab", () => {
    expect(catalogEditSystemHref({ systemId: "sys-1" })).toBe(
      "/systems/sys-1/settings",
    );
  });

  test("environment create and edit pages", () => {
    expect(catalogCreateEnvironmentHref()).toBe("/systems/environments/new");
    expect(catalogCreateEnvironmentHref({ cloneFrom: "env-1" })).toBe(
      "/systems/environments/new?cloneFrom=env-1",
    );
    expect(catalogEditEnvironmentHref({ environmentId: "env-1" })).toBe(
      "/systems/environments/env-1",
    );
  });

  test("the retired management page's ?action=create opens the New system page", () => {
    const redirect = catalogLegacyRedirects.find((entry) => entry.from === "/systems/config");
    expect(
      redirect?.to({ params: {}, search: new URLSearchParams("action=create") }),
    ).toBe("/systems/new");
  });
});
