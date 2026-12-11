import { describe, expect, test } from "bun:test";
import {
  catalogManageHref,
  newSystemNextStepHref,
  resolveCatalogEntryActions,
} from "./catalog-entry-points.logic";

describe("newSystemNextStepHref", () => {
  test("lands a new system on its Checks tab (UX critic M5)", () => {
    expect(newSystemNextStepHref({ systemId: "sys-1" })).toBe("/systems/sys-1/checks");
  });
});

describe("catalogManageHref", () => {
  test("defaults to the plain management page", () => {
    expect(catalogManageHref()).toBe("/systems?configure=1");
    expect(catalogManageHref({ intent: "browse" })).toBe("/systems?configure=1");
  });

  test("create intent opens the add-system editor via ?action=create", () => {
    expect(catalogManageHref({ intent: "create" })).toBe(
      "/systems?configure=1&action=create",
    );
  });
});

describe("resolveCatalogEntryActions", () => {
  test("global or team manager without create capability gets Manage only", () => {
    expect(
      resolveCatalogEntryActions({
        canAccessManagement: true,
        canCreateSystem: false,
        loading: false,
      }),
    ).toEqual({ showManage: true, showCreate: false });
  });

  test("a creator gets both Manage and Add system", () => {
    expect(
      resolveCatalogEntryActions({
        canAccessManagement: true,
        canCreateSystem: true,
        loading: false,
      }),
    ).toEqual({ showManage: true, showCreate: true });
  });

  test("a team creator who owns no system yet still reaches the management page", () => {
    expect(
      resolveCatalogEntryActions({
        canAccessManagement: false,
        canCreateSystem: true,
        loading: false,
      }),
    ).toEqual({ showManage: true, showCreate: true });
  });

  test("a read-only viewer gets nothing", () => {
    expect(
      resolveCatalogEntryActions({
        canAccessManagement: false,
        canCreateSystem: false,
        loading: false,
      }),
    ).toEqual({ showManage: false, showCreate: false });
  });

  test("shows nothing while access is loading", () => {
    expect(
      resolveCatalogEntryActions({
        canAccessManagement: true,
        canCreateSystem: true,
        loading: true,
      }),
    ).toEqual({ showManage: false, showCreate: false });
  });
});
