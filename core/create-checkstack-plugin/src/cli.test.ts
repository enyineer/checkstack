import { describe, expect, it } from "bun:test";
import { getFamily } from "@checkstack/scripts/scaffold";
import { pluginIdFor } from "./cli";

const idOf = (name: string, family?: Parameters<typeof getFamily>[0]["id"]) =>
  pluginIdFor({ name, family: family ? getFamily({ id: family }) : undefined });

describe("pluginIdFor", () => {
  it("is the name, with the family's prefix", () => {
    expect(idOf("widget")).toEqual({ pluginId: "widget" });
    expect(idOf("acme", "healthcheck-strategy")).toEqual({ pluginId: "healthcheck-acme" });
    expect(idOf("healthcheck-acme", "healthcheck-strategy")).toEqual({
      pluginId: "healthcheck-acme",
    });
  });

  it("refuses the id of a built-in plugin, which the new plugin would replace", () => {
    expect(idOf("healthcheck")).toEqual({
      error: expect.stringContaining("belongs to a built-in Checkstack plugin"),
    });
    // The name is fine, the id it becomes is taken.
    expect(idOf("http", "healthcheck-strategy")).toEqual({
      error: expect.stringContaining("healthcheck-http"),
    });
  });

  it("refuses names that make no identifier or package name", () => {
    for (const name of ["123", "Widget", "my_widget", "-x", "a--b", ""]) {
      expect(idOf(name)).toHaveProperty("error");
      expect(idOf(name, "storage-backend")).toHaveProperty("error");
    }
  });
});
