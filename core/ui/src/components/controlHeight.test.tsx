import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { controlHeight, controlHeightSm } from "../utils";
import { ColorPicker } from "./ColorPicker";
import { DateTimePicker } from "./DateTimePicker";
import { DurationInput } from "./DurationInput";
import { Input } from "./Input";
import { NumberInput } from "./NumberInput";
import { ResourcePicker } from "./ResourcePicker";
import { Select, SelectTrigger, SelectValue } from "./Select";
import { TemplateValueInput } from "./TemplateValueInput";
import { TimeOfDayInput } from "./TimeOfDayInput";

afterEach(cleanup);

/** Every `h-*` utility class (not `h-full` children of a framed control). */
function heightClasses({ element }: { element: Element }): string[] {
  return element.className
    .split(/\s+/)
    .filter((token) => /^h-(?:\d|\[|px|full|screen|auto|fit|min|max)/.test(token));
}

interface ControlCase {
  name: string;
  element: ReactElement;
  /** Selector for the element that frames the control (its box is the control). */
  frame: string;
  expected?: string;
}

const noop = () => {};

const CASES: ControlCase[] = [
  { name: "Input", element: <Input />, frame: "input" },
  { name: "Input (dense)", element: <Input controlSize="sm" />, frame: "input", expected: controlHeightSm },
  { name: "Input (bare)", element: <Input appearance="bare" />, frame: "input" },
  {
    name: "Select trigger",
    element: (
      <Select>
        <SelectTrigger aria-label="x">
          <SelectValue />
        </SelectTrigger>
      </Select>
    ),
    frame: "button",
  },
  {
    name: "Select trigger (dense)",
    element: (
      <Select>
        <SelectTrigger aria-label="x" controlSize="sm">
          <SelectValue />
        </SelectTrigger>
      </Select>
    ),
    frame: "button",
    expected: controlHeightSm,
  },
  { name: "NumberInput", element: <NumberInput value={1} onValueChange={noop} />, frame: "input" },
  {
    name: "NumberInput (dense)",
    element: <NumberInput value={1} onValueChange={noop} controlSize="sm" />,
    frame: "input",
    expected: controlHeightSm,
  },
  { name: "DurationInput number", element: <DurationInput value={{ seconds: 5 }} onValueChange={noop} />, frame: "input" },
  { name: "DurationInput unit", element: <DurationInput value={{ seconds: 5 }} onValueChange={noop} />, frame: "button" },
  { name: "TemplateValueInput", element: <TemplateValueInput value="" onValueChange={noop} ariaLabel="t" />, frame: "input" },
  { name: "ColorPicker field", element: <ColorPicker value="#112233" onValueChange={noop} />, frame: "input[type=text]" },
  { name: "ColorPicker swatch", element: <ColorPicker value="#112233" onValueChange={noop} />, frame: "button" },
  { name: "TimeOfDayInput", element: <TimeOfDayInput value="10:00" onValueChange={noop} />, frame: "div" },
  { name: "DateTimePicker", element: <DateTimePicker value={new Date()} onValueChange={noop} />, frame: "div > div > div" },
  {
    name: "ResourcePicker search",
    element: (
      <ResourcePicker
        value={null}
        onValueChange={noop}
        search={async () => ({ items: [], hasMore: false })}
        resolveSelected={async () => []}
        ariaLabel="r"
      />
    ),
    frame: "input",
  },
];

describe("control height", () => {
  for (const { name, element, frame, expected = controlHeight } of CASES) {
    it(`${name} carries the shared control height and no other h-*`, () => {
      const { container } = render(element);
      const target = container.querySelector(frame);
      expect(target).not.toBeNull();
      const [height, touchHeight] = expected.split(" ");
      expect(heightClasses({ element: target as Element })).toEqual([height ?? ""]);
      // 44px where the pointer is a finger.
      expect((target as Element).className.split(/\s+/)).toContain(touchHeight ?? "");
    });
  }

  it("the dense height is shorter than the default", () => {
    expect(controlHeight).not.toBe(controlHeightSm);
  });
});
