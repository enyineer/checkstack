import { describe, expect, it } from "bun:test";
import { BUILTIN_FIELD_KINDS, defineOptionsResolver } from "@checkstack/common";

import {
  defineFieldRenderer,
  defineOptionsResolverExtension,
  selectFieldRenderer,
  type FieldRendererProps,
} from "./form-slots";

describe("selectFieldRenderer", () => {
  const ext = (kind: string, rank?: number, tag = kind) => ({
    tag,
    metadata: { kind, ...(rank === undefined ? {} : { rank }) },
  });

  it("returns undefined when no renderer claims the kind", () => {
    expect(selectFieldRenderer({ extensions: [ext("a")], kind: "b" })).toBeUndefined();
  });

  it("prefers the highest rank and the earliest on a tie", () => {
    const extensions = [ext("k", 0, "first"), ext("k", 0, "second"), ext("k", 5, "ranked")];
    expect(selectFieldRenderer({ extensions, kind: "k" })?.tag).toBe("ranked");
    expect(
      selectFieldRenderer({ extensions: extensions.slice(0, 2), kind: "k" })?.tag,
    ).toBe("first");
  });
});

describe("typed contributions", () => {
  it("types a renderer's value from its kind", () => {
    const kind = BUILTIN_FIELD_KINDS.secret;
    const StringRenderer = ({ value }: FieldRendererProps<string>) => value ?? null;
    const declared = defineFieldRenderer({ kind, component: StringRenderer, rank: 2 });
    expect(declared.metadata).toEqual({ kind: "secret", rank: 2 });

    const NumberRenderer = ({ value }: FieldRendererProps<number>) => value ?? null;
    // @ts-expect-error - a number renderer cannot draw a string kind
    defineFieldRenderer({ kind, component: NumberRenderer });
  });

  it("keys an options resolver by its reference", () => {
    const ref = defineOptionsResolver({ id: "test.options" });
    const metadata = defineOptionsResolverExtension({
      resolver: ref,
      resolve: async () => [{ value: "a", label: "A" }],
    });
    expect(metadata.resolver).toBe("test.options");
  });
});
