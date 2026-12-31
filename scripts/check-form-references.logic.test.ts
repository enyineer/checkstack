import { describe, expect, test } from "bun:test";
import {
  extractFormReferences,
  readExportPath,
} from "./check-form-references.logic.ts";

describe("extractFormReferences", () => {
  test("finds resource, options and kind references with their line", () => {
    const source = [
      `const a = configString({ "x-resource": { type: catalogResourceTypes.system, action: "read" } });`,
      `const b = configString({ "x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id });`,
      `const c = field.options(TRACESTREAM_SERVICE_OPTIONS_RESOLVER, { label: "Service" });`,
      `const d = field.resource({ type: incidentResourceTypes.incident, action: "manage" });`,
      `const e = field.custom(scopeTreeKind, { label: "Scope" });`,
      `const f = configString({ "x-options-resolver": "connectionOptions" });`,
      ` * "x-options-resolver": "inDocs",`,
    ].join("\n");
    expect(
      extractFormReferences({ file: "f.ts", source }).map(
        (ref) => `${ref.kind} ${ref.value} ${ref.at}`,
      ),
    ).toEqual([
      "resolver-literal connectionOptions f.ts:6",
      "resolver-ref AUTH_USER_OPTIONS_RESOLVER f.ts:2",
      "resolver-ref TRACESTREAM_SERVICE_OPTIONS_RESOLVER f.ts:3",
      "resource catalogResourceTypes.system f.ts:1",
      "resource incidentResourceTypes.incident f.ts:4",
      "field-kind scopeTreeKind f.ts:5",
    ]);
  });

  test("reads a dotted export path", () => {
    const exports = new Map<string, unknown>([["types", { system: "catalog.system" }]]);
    expect(readExportPath({ exports, path: "types.system" })).toBe("catalog.system");
    expect(readExportPath({ exports, path: "types.nope.deeper" })).toBeUndefined();
  });
});
