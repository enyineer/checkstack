import { describe, expect, it } from "bun:test";
import { sandboxPolicySchema, sandboxPolicyUpdateSchema, toJsonSchema } from "@checkstack/common";
import {
  parseSandboxAllowList,
  sandboxFormValueToPolicyInput,
  sandboxPolicyForm,
  sandboxPolicyToFormValue,
} from "./sandbox-policy-form";

const MB = 1024 * 1024;

const SAFE_DEFAULT = sandboxPolicySchema.parse({
  enabled: true,
  onUnavailable: "degrade",
  resources: {
    cpuSeconds: 60,
    memoryBytes: 512 * MB,
    maxOpenFiles: 1024,
    maxProcesses: 256,
    maxOutputBytes: 5 * MB,
    maxFileSizeBytes: 256 * MB,
  },
  filesystem: { mode: "scratch-plus-ro" },
  network: { mode: "allowlist", allow: ["10.0.0.0/8"], denyLinkLocalAndMetadata: true },
  privilege: { mode: "drop-to-uid" },
});

const submit = (value: unknown) =>
  sandboxFormValueToPolicyInput(sandboxPolicyForm.schema.parse(value));

describe("sandboxPolicyForm", () => {
  it("round-trips a stored policy without drift", () => {
    const value = sandboxPolicyToFormValue(SAFE_DEFAULT);
    expect(value.memoryMb).toBe(512);
    expect(sandboxPolicySchema.parse(submit(value))).toEqual(SAFE_DEFAULT);
  });

  it("asks to remove an emptied limit instead of leaving it out", () => {
    const input = submit({
      ...sandboxPolicyToFormValue(SAFE_DEFAULT),
      cpuSeconds: undefined,
      memoryMb: undefined,
    });
    expect(input.resources).toMatchObject({ cpuSeconds: null, memoryBytes: null, maxOpenFiles: 1024 });
    expect(sandboxPolicyUpdateSchema.safeParse(input).success).toBe(true);
  });

  it("rejects a non-positive cap and an over-long CPU time inline", () => {
    const base = sandboxPolicyToFormValue(SAFE_DEFAULT);
    const result = sandboxPolicyForm.schema.safeParse({ ...base, memoryMb: 0, cpuSeconds: 7200 });
    expect(result.error?.issues.map((issue) => issue.path.join(".")).toSorted()).toEqual([
      "cpuSeconds",
      "memoryMb",
    ]);
  });

  it("labels every enum and renders CPU time as a duration in seconds", () => {
    const { properties } = sandboxPolicyForm.toJsonSchema() as {
      properties: Record<string, Record<string, unknown>>;
    };
    for (const key of ["onUnavailable", "networkMode", "filesystemMode", "privilegeMode"]) {
      expect(properties[key]?.["x-enum-labels"]).toBeDefined();
    }
    expect(JSON.stringify(properties.cpuSeconds)).toContain('"storedAs":"s"');
    expect(properties.memoryMb?.["x-unit"]).toBe("MB");
    expect(properties.allowText?.["x-hidden-when"]).toEqual({
      networkMode: ["unrestricted", "deny"],
    });
  });

  it("leaves the canonical schema's own hints untouched", () => {
    const { properties } = toJsonSchema(sandboxPolicySchema) as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(properties.onUnavailable?.["x-section"]).toBeUndefined();
    expect(properties.onUnavailable?.["x-enum-labels"]).toBeDefined();
  });
});

describe("parseSandboxAllowList", () => {
  it("trims, drops blank lines and keeps the order", () => {
    expect(parseSandboxAllowList(" 10.0.0.1 \n\n192.168.0.0/16\n")).toEqual([
      "10.0.0.1",
      "192.168.0.0/16",
    ]);
    expect(parseSandboxAllowList(undefined)).toEqual([]);
  });
});

/** Every text a reader sees on the form: section titles, labels, help and choices. */
function textsOf(node: unknown, key = ""): string[] {
  if (typeof node === "string") {
    return /^(title|label|description|x-label|x-description|placeholder)$/.test(key) ? [node] : [];
  }
  if (Array.isArray(node)) return node.flatMap((entry) => textsOf(entry, key));
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([name, value]) => textsOf(value, name));
}

describe("script safety speaks the language of its reader", () => {
  const JARGON =
    /\b(sandbox\w*|egress|confine\w*|caps?|capped|privileges?|allow-?list|deny|scratch|degrade|inherit|filesystem|cidr|layer|enforced?|process(es)?)\b/i;

  const texts = [
    ...textsOf(sandboxPolicyForm.toJsonSchema()),
    ...textsOf(toJsonSchema(sandboxPolicySchema)),
  ];

  it("finds the texts it reads", () => {
    expect(texts).toContain("Do not run the script");
    expect(texts).toContain("Network access");
    expect(texts).toContain("Its own temporary folder and the installed packages");
    expect(texts).toContain("A user with fewer rights");
    expect(texts).toContain("Leave a field empty for no limit.");
    expect(JARGON.test("Resource caps")).toBe(true);
  });

  it("uses no word of a Linux administrator", () => {
    expect(texts.filter((text) => JARGON.test(text))).toEqual([]);
  });

  it("keeps the stored values: only the words changed", () => {
    const { properties } = sandboxPolicyForm.toJsonSchema() as {
      properties: Record<string, { enum?: string[] }>;
    };
    expect(properties.onUnavailable?.enum).toEqual(["degrade", "fail"]);
    expect(properties.networkMode?.enum).toEqual(["unrestricted", "deny", "allowlist"]);
    expect(properties.filesystemMode?.enum).toEqual(["off", "scratch-only", "scratch-plus-ro"]);
    expect(properties.privilegeMode?.enum).toEqual(["inherit", "drop-to-uid"]);
  });
});
