import { describe, expect, it } from "bun:test";

import {
  evaluateStoryCoverage,
  exportedComponents,
  formatStoryCoverage,
  storyCoveredNames,
} from "./check-story-coverage.logic.ts";

describe("exportedComponents", () => {
  it("finds exported function, arrow, forwardRef and memo components", () => {
    const names = exportedComponents({
      fileName: "/ui/src/components/Card.tsx",
      sourceText: `
        import * as React from "react";
        export function Card() { return <div />; }
        export const CardHeader = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
        export const CardTitle = React.forwardRef<HTMLDivElement>((props, ref) => <div ref={ref} />);
        export const CardBody = memo(function CardBody() { return null; });
        const Hidden = () => <span />;
        const Local = () => <span />;
        export { Local as CardFooter };
      `,
    });
    expect(names).toEqual([
      "Card",
      "CardBody",
      "CardFooter",
      "CardHeader",
      "CardTitle",
    ]);
  });

  it("ignores types, non-component constants, hooks and lowercase helpers", () => {
    const names = exportedComponents({
      fileName: "/ui/src/components/Thing.tsx",
      sourceText: `
        export type ThingProps = { a: string };
        export interface ThingApi { b: number }
        export const THING_SIZES = ["sm", "md"];
        export const Variants = { a: "b" };
        export function useThing() { return 1; }
        export const thingVariants = cva("x");
        export const URL = () => null;
        export type { Foo } from "./foo";
      `,
    });
    expect(names).toEqual([]);
  });
});

describe("storyCoveredNames", () => {
  it("collects value imports and the story's own basename", () => {
    const names = storyCoveredNames({
      fileName: "/ui/stories/Card.stories.tsx",
      sourceText: `
        import type { Meta } from "@storybook/react";
        import { Button } from "../src/components/Button";
        import { Card, CardTitle as Title, type CardProps } from "../src/components/Card";
        import Default from "./default";
      `,
    });
    expect(names).toEqual(["Button", "Card", "CardTitle", "Default"]);
  });
});

describe("evaluateStoryCoverage", () => {
  const components = [
    { name: "Card", file: "core/ui/src/components/Card.tsx" },
    { name: "CardFooter", file: "core/ui/src/components/Card.tsx" },
    { name: "Toast", file: "core/ui/src/components/Toast.tsx" },
    { name: "Orphan", file: "core/ui/src/components/Orphan.tsx" },
  ];

  it("passes covered and allowlisted components", () => {
    const report = evaluateStoryCoverage({
      components,
      coveredNames: new Set(["Card", "CardFooter", "Toast"]),
      allowlist: { components: { Orphan: "internal part" } },
    });
    expect(report.missing).toEqual([]);
    expect(report.stale).toEqual([]);
    expect(report.covered).toBe(3);
    expect(report.allowlisted).toBe(1);
    expect(formatStoryCoverage({ report })[0]).toContain("holds");
  });

  it("reports missing components", () => {
    const report = evaluateStoryCoverage({
      components,
      coveredNames: new Set(["Card", "Toast"]),
      allowlist: { components: {} },
    });
    expect(report.missing.map((entry) => entry.name)).toEqual([
      "CardFooter",
      "Orphan",
    ]);
    const text = formatStoryCoverage({ report }).join("\n");
    expect(text).toContain("CardFooter (core/ui/src/components/Card.tsx)");
    expect(text).toContain("story-coverage-allowlist.json");
  });

  it("reports stale allowlist entries", () => {
    const report = evaluateStoryCoverage({
      components,
      coveredNames: new Set(["Card", "CardFooter", "Toast", "Orphan"]),
      allowlist: { components: { Orphan: "x", Gone: "y" } },
    });
    expect(report.stale).toEqual([
      { name: "Gone", reason: "unknown" },
      { name: "Orphan", reason: "covered" },
    ]);
    const text = formatStoryCoverage({ report }).join("\n");
    expect(text).toContain("Orphan: now has a story");
    expect(text).toContain("Gone: no exported component");
  });
});
