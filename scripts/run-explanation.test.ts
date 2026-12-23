/**
 * Guard: a failed run explains itself in the words a user knows.
 *
 * The run detail headline, the run-list row, the rule list and the AI run
 * tools all read `explainRun` (healthcheck-common). Two bugs made a failed run
 * unreadable and this file keeps both from coming back, for EVERY built-in
 * collector (found by a file sweep, so a new one cannot skip it):
 *
 * 1. A rule was said in its raw result key ("occurrenceCount: expected less
 *    than 1") where the collector's result contract has a label
 *    ("Occurrences"). For every labelled assertable field of every contract,
 *    a synthetic failing rule must read in the label - headline, rule text,
 *    rule sentence and the envelope's summary - never in the key.
 * 2. Five instances of one collector all read "Pattern occurrence". Every
 *    collector that allows several instances (`allowMultiple = true`) must
 *    implement `describeInstance`, and item names are always distinct.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { AssertableFieldDto, CollectorResultContractDto } from "../core/common/src/index.ts";
import {
  explainRun,
  runToResultEnvelope,
  type EnvelopeCollectorInfo,
} from "../core/healthcheck-common/src/index.ts";
import { collectorItemLabels } from "../core/healthcheck-common/src/run-explanation.ts";

const ROOT = join(import.meta.dir, "..");

/** Collector source files (not tests) under every `*-backend` package. */
function collectorSourceFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === "generated" || name.startsWith(".")) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        walk(path);
        continue;
      }
      if (!name.endsWith(".ts") || name.includes(".test.")) continue;
      if (/(implements|extends)\s+CollectorStrategy</.test(readFileSync(path, "utf8"))) {
        found.push(relative(ROOT, path));
      }
    }
  };
  for (const base of ["plugins", "core"]) {
    for (const pkg of readdirSync(join(ROOT, base))) {
      if (!pkg.endsWith("-backend") || pkg === "backend-api") continue;
      const src = join(ROOT, base, pkg, "src");
      try {
        if (statSync(src).isDirectory()) walk(src);
      } catch {
        // package without src/
      }
    }
  }
  return found.sort();
}

interface ContractLike {
  toDto(): CollectorResultContractDto;
  assertableFields: ReadonlyArray<string>;
}

function isContract(value: unknown): value is ContractLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "toDto" in value &&
    typeof value.toDto === "function" &&
    "assertableFields" in value &&
    Array.isArray(value.assertableFields)
  );
}

interface CollectorClass {
  prototype: { execute?: unknown; describeInstance?: unknown };
}

function isCollectorClass(value: unknown): value is CollectorClass {
  return (
    typeof value === "function" &&
    "prototype" in value &&
    typeof value.prototype === "object" &&
    value.prototype !== null &&
    "execute" in value.prototype
  );
}

const FILES = collectorSourceFiles();
const MODULES = await Promise.all(
  FILES.map(async (file) => ({ file, exports: (await import(join(ROOT, file))) as Record<string, unknown> })),
);

/** A failing outcome on `field` as the evaluator stores it. */
function failingOutcome(field: AssertableFieldDto) {
  const numeric = ["number", "duration", "bytes", "percent"].includes(field.kind);
  return {
    key: `${field.field}|equals|1`,
    field: field.field,
    operator: "equals",
    value: numeric ? "1" : "expected-value",
    valueType: numeric ? "number" : "string",
    passed: false,
    state: "fail",
    actual: numeric ? "2" : '"other-value"',
    ruleId: "rule-1",
    // An OLD run's message, in the raw key: the explanation must not use it.
    message: `${field.field}: expected to equal 1, got 2`,
  };
}

/** The key as a word of its own (a label that spells the key is fine). */
function showsRawKey({ text, field }: { text: string; field: AssertableFieldDto }): boolean {
  if (field.label.toLowerCase().includes(field.field.toLowerCase())) return false;
  return new RegExp(String.raw`(^|[^A-Za-z0-9_])${field.field}([^A-Za-z0-9_]|$)`).test(text);
}

describe("run explanations use field labels, never raw keys", () => {
  const contracts = MODULES.flatMap(({ file, exports }) =>
    Object.values(exports).filter(isContract).map((contract) => ({ file, dto: contract.toDto() })),
  );

  it("finds a result contract in every collector file", () => {
    const withContract = new Set(contracts.map(({ file }) => file));
    expect(FILES.filter((file) => !withContract.has(file))).toEqual([]);
  });

  for (const { file, dto } of contracts) {
    describe(file, () => {
      for (const field of dto.assertable) {
        it(`says ${field.field} as “${field.label}”`, () => {
          const run = {
            status: "unhealthy",
            message: `Check failed: ${field.field}: expected to equal 1, got 2`,
            metadata: {
              collectors: {
                e1: {
                  [field.field]: 2,
                  _collectorId: "x.collector",
                  _assertions: [failingOutcome(field)],
                  _verdict: { verdict: "unhealthy", decidedBy: ["rule-1"], groups: [] },
                },
              },
            },
          };
          const collectors: EnvelopeCollectorInfo[] = [
            { entryId: "e1", label: "Collector", instanceLabel: "Instance one", contract: dto },
          ];
          const explanation = explainRun({ run, collectors });
          const envelope = runToResultEnvelope({ run, collectors });
          const rule = explanation.rules[0];
          expect(rule).toBeDefined();
          const texts = {
            headline: explanation.headline ?? "",
            ruleText: rule?.text ?? "",
            ruleSentence: rule?.rule ?? "",
            summary: envelope.summary,
          };
          for (const [where, text] of Object.entries(texts)) {
            expect({ where, label: text.toLowerCase().includes(field.label.toLowerCase()) }).toEqual({
              where,
              label: true,
            });
            expect({ where, rawKey: showsRawKey({ text, field }) }).toEqual({ where, rawKey: false });
          }
          // The item is named, and the envelope rule carries the label.
          expect(texts.headline.startsWith("Instance one: ")).toBe(true);
          expect(envelope.rules?.[0]?.label).toBe(field.label);
        });
      }
    });
  }
});

describe("several instances of a collector read apart", () => {
  const multiple = FILES.filter((file) => /\ballowMultiple\s*=\s*true\b/.test(readFileSync(join(ROOT, file), "utf8")));

  it("finds the multi-instance collectors", () => {
    expect(multiple.length).toBeGreaterThan(10);
  });

  for (const file of multiple) {
    it(`${file} names each instance (describeInstance)`, () => {
      const classes = Object.values(MODULES.find((module) => module.file === file)?.exports ?? {}).filter(
        isCollectorClass,
      );
      expect(classes.length).toBeGreaterThan(0);
      for (const cls of classes) {
        const describeInstance = cls.prototype.describeInstance;
        expect(typeof describeInstance).toBe("function");
        // Old runs and transport failures carry neither: never a throw.
        if (typeof describeInstance === "function") {
          expect(() =>
            Reflect.apply(describeInstance, cls.prototype, [{ config: undefined, result: undefined }]),
          ).not.toThrow();
        }
      }
    });
  }

  it("never gives two items of one run the same name", () => {
    const collectors: EnvelopeCollectorInfo[] = [
      { entryId: "a", label: "Pattern occurrence", order: 0 },
      { entryId: "b", label: "Pattern occurrence", order: 1 },
      { entryId: "c", label: "HTTP request", instanceLabel: "GET https://x/", order: 2 },
      { entryId: "d", label: "HTTP request", instanceLabel: "GET https://x/", order: 3 },
      { entryId: "e", label: "HTTP request", instanceLabel: "GET https://y/", order: 4 },
    ];
    const labels = collectorItemLabels({
      entries: collectors.map(({ entryId }) => ({ entryId })),
      collectors,
    });
    expect(new Set(labels.values()).size).toBe(collectors.length);
    expect(labels.get("e")).toBe("GET https://y/");
  });
});
