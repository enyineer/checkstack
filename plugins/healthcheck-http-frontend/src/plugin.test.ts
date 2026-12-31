import { describe, expect, it } from "bun:test";
import { FieldRendererSlot } from "@checkstack/frontend-api";
import { httpStepsKind } from "@checkstack/healthcheck-http-common";
import plugin from "./index";

describe("the HTTP flow frontend plugin", () => {
  it("draws the field kind the flow collector declares for its steps", () => {
    const extension = plugin.extensions?.find((candidate) => candidate.slot.id === FieldRendererSlot.id);
    expect(extension).toBeDefined();
    expect((extension?.metadata as { kind: string } | undefined)?.kind).toBe(httpStepsKind.id);
  });

  it("is registered under the plugin id of the HTTP check", () => {
    expect(plugin.metadata.pluginId).toBe("healthcheck-http");
  });
});
