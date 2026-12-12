import { describe, expect, test } from "bun:test";
import { auditFormControls } from "./check-form-controls.logic.ts";

describe("auditFormControls", () => {
  test("counts a native select", () => {
    expect(
      auditFormControls({ source: `<select value={x}>\n<option/></select>` }),
    ).toEqual({ "native-select": 1, "time-number": 0 });
  });

  test("counts a number input labelled with a time unit", () => {
    const source = [
      `<Label htmlFor="interval">Interval (seconds)</Label>`,
      `<Input`,
      `  id="interval"`,
      `  type="number"`,
      `/>`,
    ].join("\n");
    expect(auditFormControls({ source })["time-number"]).toBe(1);
  });

  test("does not read a min / max bounds prop as the unit minutes", () => {
    const source = [
      `<Label>Max concurrent runs</Label>`,
      `<Input`,
      `  type="number"`,
      `  min={1}`,
      `  max="1000"`,
      `/>`,
    ].join("\n");
    expect(auditFormControls({ source })["time-number"]).toBe(0);
  });

  test("still counts a bounded number input labelled in minutes", () => {
    const source = [
      `<Label>Window (minutes)</Label>`,
      `<Input type="number" min={1} max={1440} />`,
    ].join("\n");
    expect(auditFormControls({ source })["time-number"]).toBe(1);
  });

  test("ignores a plain number input, comments and non-element uses", () => {
    const source = [
      `<Label>Retries</Label>`,
      `<Input type="number" />`,
      `// a <select> in a comment, timeout`,
      `const schema = { type: "number" }; // seconds`,
    ].join("\n");
    expect(auditFormControls({ source })).toEqual({
      "native-select": 0,
      "time-number": 0,
    });
  });
});
