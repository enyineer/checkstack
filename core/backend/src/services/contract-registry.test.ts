import { describe, expect, it } from "bun:test";
import {
  createContractRegistry,
  ObservableContractMap,
} from "./contract-registry";

const contract = { ping: {} } as never;

describe("ObservableContractMap", () => {
  it("notifies on set and on delete of an existing entry", () => {
    const map = new ObservableContractMap();
    let calls = 0;
    map.subscribe(() => calls++);
    map.set("a", contract);
    expect(calls).toBe(1);
    map.delete("a");
    expect(calls).toBe(2);
    map.delete("missing");
    expect(calls).toBe(2);
  });

  it("stops notifying after unsubscribe and survives throwing listeners", () => {
    const map = new ObservableContractMap();
    let calls = 0;
    map.subscribe(() => {
      throw new Error("boom");
    });
    const off = map.subscribe(() => calls++);
    map.set("a", contract);
    expect(calls).toBe(1);
    off();
    map.set("b", contract);
    expect(calls).toBe(1);
  });
});

describe("createContractRegistry", () => {
  it("exposes the live map and change events", () => {
    const map = new ObservableContractMap();
    const registry = createContractRegistry({ contracts: map });
    let calls = 0;
    const off = registry.onChange(() => calls++);
    map.set("incident", contract);
    expect(registry.getContracts().get("incident")).toBe(contract);
    expect(calls).toBe(1);
    off();
    map.delete("incident");
    expect(calls).toBe(1);
    expect(registry.getContracts().has("incident")).toBe(false);
  });

  it("returns a static view for a plain Map", () => {
    const registry = createContractRegistry({ contracts: new Map() });
    expect(() => registry.onChange(() => {})()).not.toThrow();
  });
});
