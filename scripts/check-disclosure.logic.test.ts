import { describe, expect, test } from "bun:test";
import { auditDisclosure } from "./check-disclosure.logic.ts";

const audit = (sourceText: string) =>
  auditDisclosure({ fileName: "x.tsx", sourceText });

describe("auditDisclosure", () => {
  test("flags a literal aria-expanded in every spelling", () => {
    const report = audit(
      [
        `const a = <button aria-expanded={false} />;`,
        `const b = <button aria-expanded={true} />;`,
        `const c = <button aria-expanded="false" />;`,
        `const d = <button aria-expanded={"true"} />;`,
      ].join("\n"),
    );
    expect(report.violations.map((v) => v.kind)).toEqual([
      "literal-aria-expanded",
      "literal-aria-expanded",
      "literal-aria-expanded",
      "literal-aria-expanded",
    ]);
    expect(report.violations.map((v) => v.line)).toEqual([1, 2, 3, 4]);
  });

  test("counts, but does not flag, a state-derived aria-expanded", () => {
    const report = audit(`const a = <button aria-expanded={open} />;`);
    expect(report.violations).toEqual([]);
    expect(report.handWrittenAriaExpanded).toBe(1);
  });

  test("ignores a selector string and spread props", () => {
    const report = audit(
      [
        `const s = '[role="combobox"][aria-expanded="true"]';`,
        `const a = <button {...triggerProps} />;`,
      ].join("\n"),
    );
    expect(report.violations).toEqual([]);
    expect(report.handWrittenAriaExpanded).toBe(0);
  });

  test("flags a single accordion that cannot be closed", () => {
    expect(
      audit(`const a = <Accordion mode="single"><x /></Accordion>;`)
        .violations[0]?.kind,
    ).toBe("accordion-cannot-close");
    expect(audit(`const a = <Accordion />;`).violations[0]?.kind).toBe(
      "accordion-cannot-close",
    );
    expect(
      audit(`const a = <Accordion mode="optional" />;`).violations,
    ).toEqual([]);
    expect(
      audit(`const a = <Accordion mode="multiple" />;`).violations,
    ).toEqual([]);
  });

  test("flags an accordion with a key", () => {
    const report = audit(
      "const a = <Accordion key={ids.join(',')} mode=\"multiple\" />;",
    );
    expect(report.violations.map((v) => v.kind)).toEqual(["accordion-key"]);
  });

  test("does not mistake AccordionItem for an Accordion", () => {
    expect(
      audit(`const a = <AccordionItem key={x.id} value="a" />;`).violations,
    ).toEqual([]);
  });

  test("flags a link or button inside <summary>", () => {
    const report = audit(
      `const a = <details><summary>Run <Link to="/x">Open</Link></summary></details>;`,
    );
    expect(report.violations.map((v) => v.kind)).toEqual([
      "interactive-in-summary",
    ]);
    expect(
      audit(
        `const a = <details><summary>Run</summary><Link to="/x">Open</Link></details>;`,
      ).violations,
    ).toEqual([]);
  });
});

describe("auditDisclosure: clickable non-controls", () => {
  const kinds = (source: string) =>
    audit(source).violations.map((violation) => violation.kind);

  test("flags a plain element with onClick and no keyboard path", () => {
    expect(kinds(`const a = <div onClick={go}>x</div>;`)).toEqual([
      "clickable-non-control",
    ]);
    expect(kinds(`const a = <tr onClick={go}><td>x</td></tr>;`)).toEqual([
      "clickable-non-control",
    ]);
    expect(kinds(`const a = <span onClick={go}>x</span>;`)).toEqual([
      "clickable-non-control",
    ]);
  });

  test("a role without a keyboard handler (or the reverse) is still flagged", () => {
    expect(kinds(`const a = <div role="button" onClick={go} />;`)).toEqual([
      "clickable-non-control",
    ]);
    expect(kinds(`const a = <div onKeyDown={k} onClick={go} />;`)).toEqual([
      "clickable-non-control",
    ]);
    expect(
      kinds(
        `const a = <div role="presentation" onKeyDown={k} onClick={go} />;`,
      ),
    ).toEqual(["clickable-non-control"]);
  });

  test("accepts a control role plus a keyboard handler, also conditional", () => {
    expect(
      kinds(
        `const a = <div role="button" tabIndex={0} onKeyDown={k} onClick={go} />;`,
      ),
    ).toEqual([]);
    expect(
      kinds(
        `const a = <div role={on ? "button" : undefined} onKeyDown={k} onClick={on ? go : undefined} />;`,
      ),
    ).toEqual([]);
  });

  test("ignores native controls and components", () => {
    expect(
      kinds(
        `const a = <><button onClick={go} /><a onClick={go} /><input onClick={go} /><label onClick={go} /><Card onClick={go} /></>;`,
      ),
    ).toEqual([]);
  });

  test("a justified marker (with a reason) allows it; a bare marker does not", () => {
    expect(
      kinds(
        `const a = (\n  // clickable-ok: stop-propagation wrapper\n  <div onClick={stop} />\n);`,
      ),
    ).toEqual([]);
    expect(
      kinds(
        `const a = (\n  <div>\n    {/* clickable-ok: delegated link handler */}\n    <div onClick={stop} />\n  </div>\n);`,
      ),
    ).toEqual([]);
    expect(
      kinds(`const a = (\n  // clickable-ok:\n  <div onClick={stop} />\n);`),
    ).toEqual(["clickable-non-control"]);
  });

  test("a marker two elements away does not leak onto a later element", () => {
    expect(
      kinds(
        `const a = (\n  // clickable-ok: first\n  <div onClick={a}>\n    <p>one</p>\n    <p>two</p>\n    <div onClick={b} />\n  </div>\n);`,
      ),
    ).toEqual(["clickable-non-control"]);
  });
});
