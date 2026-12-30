import { describe, expect, it } from "bun:test";
import { isManualEntry } from "./system-entity-picker.logic";

const loaded = new Set(["sys-1"]);

describe("manual entry of the system picker", () => {
  it("does not open for an id while the systems are still loading", () => {
    expect(isManualEntry({ choice: undefined, value: "sys-1", knownSystemIds: undefined })).toBe(false);
    expect(isManualEntry({ choice: undefined, value: "sys-1", knownSystemIds: loaded })).toBe(false);
  });

  it("opens for a template at once and for an unknown id once loaded", () => {
    const template = "{{ trigger.payload.systemId }}";
    expect(isManualEntry({ choice: undefined, value: template, knownSystemIds: undefined })).toBe(true);
    expect(isManualEntry({ choice: undefined, value: "gone", knownSystemIds: loaded })).toBe(true);
  });

  it("keeps what the operator chose", () => {
    expect(isManualEntry({ choice: false, value: "gone", knownSystemIds: loaded })).toBe(false);
    expect(isManualEntry({ choice: true, value: "sys-1", knownSystemIds: loaded })).toBe(true);
  });
});
