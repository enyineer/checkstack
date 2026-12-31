import { describe, expect, it } from "bun:test";
import type { HealthCheckConfiguration } from "@checkstack/healthcheck-common";
import { healthCheckActions } from "./HealthCheckList";

const noop = () => {};
const labels = ({ paused, canManage }: { paused: boolean; canManage: boolean }) => {
  const { primary, more } = healthCheckActions({
    config: { id: "c1", name: "Checkout", paused } as HealthCheckConfiguration,
    isLocked: false,
    onEdit: noop,
    onDelete: noop,
    onPause: noop,
    onResume: noop,
    canManage,
    canOperate: true,
  });
  return [primary, ...(more ?? [])].map((action) =>
    action && "label" in action ? action.label : (action as { kind?: string } | undefined)?.kind,
  );
};

describe("the actions of one health check", () => {
  // BC-71: the row menu of one check said "Pause checks".
  it("name the one check they act on", () => {
    expect(labels({ paused: false, canManage: true })).toEqual(["edit", "Pause", "delete"]);
    expect(labels({ paused: true, canManage: true })).toEqual(["edit", "Resume", "delete"]);
  });

  it("leave a responder with pausing alone", () => {
    expect(labels({ paused: false, canManage: false })).toEqual(["Pause"]);
  });
});
