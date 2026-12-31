import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  acceptedAriaAttributes,
  createKitProgram,
  findIgnoredAriaAttributes,
  findInvisibleLabels,
  findPropNameHits,
  sourcePaths,
} from "./ui-prop-names.logic";

/**
 * One word for one thing in every component of `@checkstack/ui`, so a plugin
 * author who knows one component can guess the next. A new prop with an old or
 * foreign name fails here, before it is public and a rename breaks plugins.
 */
const ROOT = path.resolve(import.meta.dir, "..");

/** The hits in one made-up kit file. */
function hitsOf(source: string): string[] {
  const entry = "/kit/index.ts";
  const host: ts.CompilerHost = {
    ...ts.createCompilerHost({}),
    getSourceFile: (file, target) => (file === entry ? ts.createSourceFile(file, source, target, true) : undefined),
    fileExists: (file) => file === entry,
    readFile: (file) => (file === entry ? source : undefined),
  };
  const program = ts.createProgram([entry], { noLib: true, strict: true, target: ts.ScriptTarget.ESNext }, host);
  return findPropNameHits({ program, entries: [entry], isOwn: (file) => file === entry }).hits.map((hit) => hit.prop);
}

describe("findPropNameHits", () => {
  it.each([
    ["a busy word", "export function A(props: { isLoading?: boolean; saving: boolean }) {}", ["A.isLoading", "A.saving"]],
    ["an own aria attribute", 'export interface AProps { "aria-label"?: string }', ["AProps.aria-label"]],
    ["a value passed to onChange", "export function A(props: { value: string; onChange: (next: string) => void }) {}", ["A.onChange"]],
    ["an onChange that passes nothing", "export function A(props: { onChange?: () => void }) {}", ["A.onChange"]],
    [
      "undefined for nothing",
      "export function A(props: { value: string | undefined; onValueChange: (value: string | undefined) => void }) {}",
      ["A.value", "A.onValueChange"],
    ],
    ["a change without its value", "export function A(props: { active: string; onValueChange: (value: string) => void }) {}", ["A.onValueChange"]],
    ["a foreign tone", 'export function A(props: { tone?: "ok" | "danger"; deltaTone: "good" }) {}', ["A.tone", "A.deltaTone"]],
    ["a tone for something else", 'export function A(props: { tone?: "raised" | "sunken" }) {}', ["A.tone"]],
    ["a tone called variant", 'export function A(props: { variant?: "default" | "error" }) {}', ["A.variant"]],
    ["a foreign size", 'export function A(props: { size?: "default" | "sm" }) {}', ["A.size"]],
    ["dialog texts", "export function A(props: { open: boolean; onClose: () => void; message: string; confirmText: string }) {}", ["A.onClose", "A.message", "A.confirmText"]],
    ["heading levels", 'export function A(props: { level: 2 | 3 }) {}\nexport function B(props: { as?: "h1" | "h2" }) {}', ["A.level", "B.as"]],
    ["mode flags", "export function A(props: { multiple?: boolean; allowDeselect?: boolean }) {}", ["A.multiple", "A.allowDeselect"]],
    ["a nested object", 'export function A(props: { line?: { tone?: "warn" } }) {}', ["A.line.tone"]],
    ["an argument of a callback", 'export function A(props: { render: (args: { onChange: (next: string) => void }) => void }) {}', ["A.render.onChange"]],
    ["an argument of a hook and of what it returns", 'export function useA(props: { saving: boolean }): { show: (args: { tone: "warn" }) => void } { throw 0 }', ["useA.saving", "useA.tone"]],
  ])("flags %s", (_name, source, expected) => {
    expect(hitsOf(source)).toEqual(expected);
  });

  it("accepts the names of the kit, DOM events and what a hook returns", () => {
    expect(
      hitsOf(`
        interface ChangeEvent { target: { value: string } }
        type Tone = "neutral" | "muted" | "info" | "success" | "warning" | "danger";
        export interface AProps {
          ariaLabel: string; pending?: boolean; open: boolean; onOpenChange: (open: boolean) => void;
          value: "a" | null; onValueChange: (value: "a" | null) => void;
          tone?: Tone; variant?: "primary" | "destructive"; size?: "sm" | "md" | "icon"; headingLevel?: 2 | 3;
          mode?: "single" | "optional" | "multiple"; as?: "div" | "section";
          onChange?: (event: ChangeEvent) => void;
        }
        export function Line(props: { values: readonly number[] }) {}
        export function useForm(): { isLoading: boolean } { throw 0 }
        export function plain(args: { saving: boolean }) {}
      `),
    ).toEqual([]);
  });
});

describe("findInvisibleLabels", () => {
  const find = (source: string) => findInvisibleLabels({ source, file: "a.tsx" });

  it("flags a label that is only an accessible name", () => {
    expect(find("const A = ({ label }) => <div aria-label={label}><i /></div>;")).toHaveLength(1);
    expect(find("const A = ({ label }) => <Menu ariaLabel={`Actions for ${label}`} />;")).toHaveLength(1);
  });

  it("accepts a label people see, as text or as a tooltip", () => {
    expect(find("const A = ({ label }) => <button aria-label={label}>{label}</button>;")).toEqual([]);
    expect(find("const A = ({ label }) => <button aria-label={label} title={label} />;")).toEqual([]);
    expect(find("const A = ({ ariaLabel }) => <div aria-label={ariaLabel} />;")).toEqual([]);
  });
});

describe("findIgnoredAriaAttributes", () => {
  const accepted = new Map([
    ["Toggle", new Set<string>()],
    ["Button", new Set(["aria-label"])],
  ]);
  const find = (source: string) => findIgnoredAriaAttributes({ source, file: "core/demo/src/a.tsx", accepted });

  it("flags an aria attribute a kit component does not take", () => {
    expect(find('import { Toggle as Switch } from "@checkstack/ui";\nconst a = <Switch aria-label="On" />;')).toEqual([
      "core/demo/src/a.tsx:2 <Switch aria-label>",
    ]);
  });

  it("accepts it on a component that passes it on and on other components", () => {
    expect(find('import { Button } from "@checkstack/ui";\nconst a = <Button aria-label="Close" />;')).toEqual([]);
    expect(find('import { Toggle } from "./mine";\nconst a = <Toggle aria-label="On" />;')).toEqual([]);
  });
});

describe("@checkstack/ui", () => {
  it("uses one name for one thing in every exported prop", () => {
    const { program, entries } = createKitProgram({ root: ROOT });
    const kit = path.join(ROOT, "core/ui/src/");
    const { hits, checked } = findPropNameHits({ program, entries, isOwn: (file) => file.startsWith(kit) });
    // The walk works: it saw the props of components, hooks and nested objects.
    expect(checked.size).toBeGreaterThan(800);
    for (const prop of ["Select.value", "Alert.tone", "StatTile.sparkline.tone", "useStepList.onStepsChange", "useToast.tone"]) {
      expect(checked).toContain(prop);
    }
    expect(hits.map((hit) => `${hit.prop}: ${hit.problem}`)).toEqual([]);
  }, 120_000);

  it("calls a name nobody can see ariaLabel, not label", async () => {
    const hits: string[] = [];
    for await (const file of new Glob("core/ui/src/**/*.tsx").scan({ cwd: ROOT })) {
      if (/\.test\.tsx$/.test(file)) continue;
      hits.push(...findInvisibleLabels({ source: readFileSync(path.join(ROOT, file), "utf8"), file }));
    }
    expect(hits).toEqual([]);
  });

  it("gets no aria attribute it would drop", async () => {
    const accepted = acceptedAriaAttributes(createKitProgram({ root: ROOT }));
    expect(accepted.get("Toggle")?.has("aria-label")).toBe(false);
    expect(accepted.get("Button")?.has("aria-label")).toBe(true);
    const hits: string[] = [];
    for await (const file of new Glob("{core,plugins}/*/{src,stories}/**/*.{tsx,tsx.hbs}").scan({ cwd: ROOT })) {
      if (file.includes("node_modules")) continue;
      hits.push(...findIgnoredAriaAttributes({ source: readFileSync(path.join(ROOT, file), "utf8"), file, accepted }));
    }
    expect(hits).toEqual([]);
  }, 120_000);

  it("publishes no path of a source file", () => {
    expect(sourcePaths({ exports: { ".": "./src/index.ts", "./src/theme.css": "./src/theme.css" } })).toEqual(["./src/theme.css"]);
    const manifest: { exports: Record<string, unknown> } = JSON.parse(
      readFileSync(path.join(ROOT, "core/ui/package.json"), "utf8"),
    );
    expect(sourcePaths(manifest)).toEqual([]);
  });
});
