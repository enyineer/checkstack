import { describe, expect, test } from "bun:test";
import { auditFormLayout } from "./check-form-layout.logic.ts";

const rules = ({ source }: { source: string }) =>
  auditFormLayout({ source }).map((finding) => finding.rule);

describe("auditFormLayout", () => {
  test("flags a raw label, but not Label", () => {
    expect(rules({ source: `<label htmlFor="a">A</label>` })).toEqual(["raw-label"]);
    expect(rules({ source: `<Label htmlFor="a">A</Label>` })).toEqual([]);
  });

  test("flags a datalist and a list= input", () => {
    expect(rules({ source: `<datalist id="x"></datalist>` })).toEqual(["native-datalist"]);
    expect(rules({ source: `<Input list="x" />` })).toEqual(["native-datalist"]);
    expect(rules({ source: `<input\n list={id}\n/>` })).toEqual(["native-datalist"]);
    expect(rules({ source: `<StepList list={list} />` })).toEqual([]);
  });

  test("flags an h-* class on a control but not the dense prop", () => {
    expect(rules({ source: `<Input className="h-9 w-full" />` })).toEqual(["control-height-override"]);
    expect(rules({ source: `<SelectTrigger className={cn("sm:h-10", x)}>` })).toEqual([
      "control-height-override",
    ]);
    expect(rules({ source: `<Input controlSize="sm" className="w-full text-xs" />` })).toEqual([]);
    expect(rules({ source: `<Avatar className="h-9" />` })).toEqual([]);
  });

  test("flags a grid of two labeled columns", () => {
    const source = `
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="space-y-1"><Label>A</Label><Input /></div>
        <div className="space-y-1"><Label>B</Label><Input /></div>
      </div>`;
    expect(rules({ source })).toEqual(["hand-rolled-form-row"]);
  });

  test("flags a local component that is the grid around labeled children", () => {
    const source = `
      const Columns = ({ children }) => (
        <section className="p-4">
          <div className="grid gap-3 sm:grid-cols-2">{children}</div>
        </section>
      );
      const Page = () => (
        <Columns>
          <FormRow label="A"><Input /></FormRow>
          <FormRow label="B"><Input /></FormRow>
        </Columns>
      );`;
    expect(rules({ source })).toEqual(["hand-rolled-form-row"]);
  });

  test("accepts a local component that puts its children into a FormGrid", () => {
    const source = `
      function Columns({ children }) {
        return <section><FormGrid columns={2}>{children}</FormGrid></section>;
      }
      const Page = () => (
        <Columns>
          <FormRow label="A"><Input /></FormRow>
          <FormRow label="B"><Input /></FormRow>
        </Columns>
      );`;
    expect(rules({ source })).toEqual([]);
  });

  test("flags a flex row of labeled FormRows", () => {
    const source = `
      <div className="flex gap-3">
        <FormRow label="A"><Input /></FormRow>
        <FormRow label="B"><Input /></FormRow>
      </div>`;
    expect(rules({ source })).toEqual(["hand-rolled-form-row"]);
  });

  test("accepts FormGrid, a single labeled control and a flex column", () => {
    expect(
      rules({
        source: `<FormGrid><FormRow label="A"><Input /></FormRow><FormRow label="B"><Input /></FormRow></FormGrid>`,
      }),
    ).toEqual([]);
    expect(
      rules({
        source: `<div className="flex items-center gap-2"><Label>A</Label><Input /><Button>Go</Button></div>`,
      }),
    ).toEqual([]);
    expect(
      rules({
        source: `<div className="flex flex-col"><FormRow label="A"><Input /></FormRow><FormRow label="B"><Input /></FormRow></div>`,
      }),
    ).toEqual([]);
  });

  test("accepts inline label + control pairs in a row (switch captions)", () => {
    const source = `
      <div className="flex flex-wrap gap-4">
        <span className="flex items-center gap-2"><Toggle id="a" /><Label htmlFor="a">A</Label></span>
        <span className="flex items-center gap-2"><Label htmlFor="b">B</Label><Select /></span>
      </div>`;
    expect(rules({ source })).toEqual([]);
  });

  test("ignores generics, comparisons and comments", () => {
    const source = [
      `const [a, setA] = useState<string>("");`,
      `if (a < b && c > d) {}`,
      `// <label> in a comment`,
      `/* <datalist /> */`,
    ].join("\n");
    expect(rules({ source })).toEqual([]);
  });

  test("reports the line of the offender", () => {
    expect(auditFormLayout({ source: `<div>\n<label>x</label>\n</div>` })).toEqual([
      { rule: "raw-label", line: 2 },
    ]);
  });
});
