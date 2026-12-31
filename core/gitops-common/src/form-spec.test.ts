import { describe, expect, expectTypeOf, it } from "bun:test";
import { z } from "zod";
import { defineForm, field, type ResourceType } from "@checkstack/common";
import { toGitOpsSpec } from "./form-spec";

const V = "checkstack.dev/v1";
const systemType = "catalog.system" as ResourceType;

const form = defineForm(
  z.object({
    systemId: field.resource({ type: systemType, action: "manage", label: "System" }),
    peerIds: field.resource({ type: systemType, action: "read", label: "Peers", multiple: true }).default([]),
    target: field.percent({ label: "Target" }),
    mode: field.enum(["a", "b"], { label: "Mode", labels: { a: "A", b: "B" } }).default("a"),
    metadata: z.record(z.string(), z.string()).optional(),
    teamId: z.string().optional(),
  }),
);

const spec = toGitOpsSpec({
  form,
  refs: {
    systemId: { as: "systemRef", kind: "System" },
    peerIds: { as: "peerRefs", kind: "System" },
  },
  rename: { metadata: "fields" },
  omit: ["teamId"],
});

describe("toGitOpsSpec", () => {
  it("swaps resource fields for entity references under the mapped key", () => {
    expect(Object.keys(spec.specSchema.shape).toSorted()).toEqual(
      ["fields", "mode", "peerRefs", "systemRef", "target"].toSorted(),
    );
    expect(
      spec.specSchema.safeParse({ systemRef: { apiVersion: V, kind: "System", name: "api" }, target: 99 }).success,
    ).toBe(true);
    // A raw id is not a reference.
    expect(spec.specSchema.safeParse({ systemRef: "uuid", target: 99 }).success).toBe(false);
  });

  it("keeps the form's bounds for plain fields", () => {
    const result = spec.specSchema.safeParse({ systemRef: { apiVersion: V, kind: "System", name: "a" }, target: 120 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["target"]);
  });

  it("turns form defaults into optional spec fields (read as authored)", () => {
    const parsed = spec.specSchema.parse({ systemRef: { apiVersion: V, kind: "System", name: "a" }, target: 50 });
    expect(parsed.mode).toBeUndefined();
    expect(parsed.peerRefs).toBeUndefined();
  });

  it("tracks the form: a field added to the form appears in the spec", () => {
    const extended = toGitOpsSpec({
      form: form.schema.extend({ note: field.text({ label: "Note" }).optional() }),
      refs: { systemId: { as: "systemRef", kind: "System" }, peerIds: { as: "peerRefs", kind: "System" } },
      omit: ["teamId"],
    });
    expect(Object.keys(extended.specSchema.shape)).toContain("note");
  });

  it("refuses an unmapped resource field", () => {
    expect(() => toGitOpsSpec({ form, omit: ["teamId"] })).toThrow(/field "systemId" is a field.resource/);
  });

  it("refuses a mapping to a key the form does not have", () => {
    expect(() =>
      toGitOpsSpec({
        form,
        refs: {
          systemId: { as: "systemRef", kind: "System" },
          peerIds: { as: "peerRefs", kind: "System" },
        },
        // @ts-expect-error - not a field of the form
        rename: { missing: "x" },
      }),
    ).toThrow(/"missing" is not a field of the form/);
  });

  it("resolves a spec back into the form value", async () => {
    const ids: Record<string, string> = { api: "id-api", db: "id-db" };
    const value = await spec.toFormValue({
      spec: {
        systemRef: { apiVersion: V, kind: "System", name: "api" },
        peerRefs: [{ apiVersion: V, kind: "System", name: "db" }],
        target: 99.9,
        fields: { tier: "1" },
      },
      resolveRef: async (ref) => ids[ref.name],
    });
    expect(value).toEqual({ systemId: "id-api", peerIds: ["id-db"], target: 99.9, metadata: { tier: "1" } });
    expectTypeOf(value.systemId).toEqualTypeOf<string>();
  });

  it("rejects a reference to another kind (the ref kind is enforced)", async () => {
    const single = spec.specSchema.safeParse({
      systemRef: { apiVersion: V, kind: "Healthcheck", name: "api" },
      target: 99,
    });
    expect(single.success).toBe(false);
    expect(single.error?.issues[0]?.path).toEqual(["systemRef", "kind"]);
    const list = spec.specSchema.safeParse({
      systemRef: { apiVersion: V, kind: "System", name: "api" },
      peerRefs: [{ apiVersion: V, kind: "Group", name: "x" }],
      target: 99,
    });
    expect(list.success).toBe(false);
    // Even an unvalidated spec cannot resolve a ref of the wrong kind.
    let resolved = false;
    await expect(
      spec.toFormValue({
        spec: { systemRef: { apiVersion: V, kind: "Healthcheck", name: "api" }, target: 1 },
        resolveRef: async () => {
          resolved = true;
          return "some-id";
        },
      }),
    ).rejects.toThrow(/must reference a System/);
    expect(resolved).toBe(false);
  });

  it("names an unresolvable reference", async () => {
    await expect(
      spec.toFormValue({
        spec: { systemRef: { apiVersion: V, kind: "System", name: "ghost" }, target: 1 },
        resolveRef: async () => undefined,
      }),
    ).rejects.toThrow(/Cannot resolve system ref "ghost" \(kind: System\)/);
  });

  it("types the spec from the form", () => {
    type Spec = z.input<typeof spec.specSchema>;
    expectTypeOf<Spec["systemRef"]>().toEqualTypeOf<{ apiVersion: string; kind: string; name: string }>();
    expectTypeOf<Spec["target"]>().toEqualTypeOf<number>();
    // @ts-expect-error - the form's id key is not part of the spec
    expectTypeOf<Spec["systemId"]>().toBeNever();
  });

  it("keeps whole-form checks when the spec is the form unchanged", () => {
    const checked = z
      .object({ a: z.number(), b: z.number() })
      .superRefine((value, ctx) => {
        if (value.a > value.b) ctx.addIssue({ code: "custom", message: "a must not exceed b" });
      });
    const unchanged = toGitOpsSpec({ form: checked, keepDefaults: true });
    expect(unchanged.specSchema.safeParse({ a: 2, b: 1 }).success).toBe(false);
    // A mapped spec would silently drop the check, so it is refused.
    expect(() => toGitOpsSpec({ form: checked, rename: { a: "x" } })).toThrow(/object-level checks/);
  });
});
