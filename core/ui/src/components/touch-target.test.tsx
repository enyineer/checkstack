import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { X } from "lucide-react";
import type { ReactElement } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./Accordion";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { Chip } from "./Chip";
import { CollapsibleDetailCard } from "./CollapsibleDetailCard";
import { Disclosure } from "./Disclosure";
import { DeleteIconButton, IconButton } from "./IconButton";
import { Input } from "./Input";
import { ListboxOption } from "./ListboxOption";
import { DropdownMenuItem } from "./Menu";
import { RowAction } from "./RowActions";
import { RowButton } from "./RowButton";
import { SegmentedControl } from "./SegmentedControl";
import { Tabs } from "./Tabs";
import { Toggle } from "./Toggle";
import { FreshnessIndicator } from "./status/FreshnessIndicator";
import { StepBadge } from "./step-editor/StepBadge";

afterEach(cleanup);

const noop = () => {};

/**
 * Every control gives 44px where the pointer is a finger. The REAL boxes are
 * measured in a browser by the touch pass of `bun run storybook:test`; this is
 * its fast version, so a lost class fails in the unit suite too.
 */
const COARSE_44 = "[@media(pointer:coarse)]:min-h-11";
/** A small boxed control: its box stays compact inside an invisible 44px area. */
const COMPACT_44 = "[@media(pointer:coarse)]:after:min-h-11";

const CASES: Array<{ name: string; element: ReactElement; expected?: string }> = [
  { name: "Button", element: <Button>Save</Button> },
  { name: "Button sm", element: <Button size="sm">Save</Button>, expected: COMPACT_44 },
  { name: "Button link", element: <Button variant="link">Open</Button> },
  { name: "Button with a caller's height", element: <Button className="h-6 min-h-0">Save</Button> },
  { name: "IconButton xs", element: <IconButton label="Close" icon={<X />} size="xs" /> },
  { name: "DeleteIconButton", element: <DeleteIconButton label="Delete" size="sm" /> },
  { name: "RowAction", element: <RowAction kind="edit" name="api" />, expected: COMPACT_44 },
  { name: "Chip (button)", element: <Chip onClick={noop}>errors</Chip>, expected: COMPACT_44 },
  { name: "Chip (remove)", element: <Chip onRemove={noop}>Platform</Chip>, expected: COMPACT_44 },
  { name: "Tabs", element: <Tabs items={[{ id: "a", label: "A" }]} value="a" onValueChange={noop} /> },
  { name: "Disclosure", element: <Disclosure label="More" /> },
  { name: "Disclosure row", element: <Disclosure label="More" variant="row" /> },
  { name: "CollapsibleDetailCard", element: <CollapsibleDetailCard title="Logs" /> },
  { name: "DropdownMenuItem", element: <DropdownMenuItem dense>Edit</DropdownMenuItem> },
  { name: "ListboxOption", element: <ListboxOption onSelect={noop}>api</ListboxOption> },
  { name: "RowButton", element: <RowButton>api</RowButton> },
  {
    name: "SegmentedControl",
    element: (
      <SegmentedControl
        ariaLabel="View"
        size="sm"
        options={[{ value: "a", label: "A" }]}
        value="a"
        onValueChange={noop}
      />
    ),
    expected: COMPACT_44,
  },
  {
    name: "AccordionTrigger",
    element: (
      <Accordion>
        <AccordionItem value="a">
          <AccordionTrigger>A</AccordionTrigger>
          <AccordionContent>B</AccordionContent>
        </AccordionItem>
      </Accordion>
    ),
  },
  { name: "Input", element: <Input controlSize="sm" /> },
  { name: "FreshnessIndicator", element: <FreshnessIndicator mode="live" onToggle={noop} /> },
  { name: "FreshnessIndicator retry", element: <FreshnessIndicator mode="failed" onRetry={noop} /> },
  { name: "StepBadge", element: <StepBadge status="passed" onClick={noop} /> },
  {
    name: "Toggle",
    element: <Toggle checked onCheckedChange={noop} ariaLabel="Email" />,
    expected: "[@media(pointer:coarse)]:after:min-h-11",
  },
  {
    name: "Checkbox",
    element: <Checkbox aria-label="All" />,
    expected: "[@media(pointer:coarse)]:size-11",
  },
];

describe("touch target", () => {
  for (const { name, element, expected = COARSE_44 } of CASES) {
    it(`${name} gives a finger 44px`, () => {
      const { container } = render(element);
      const control = container.querySelector("button,input,[role=option]");
      expect(control?.className.split(/\s+/)).toContain(expected);
    });
  }

  it("an inline button in a sentence keeps the line height", () => {
    const { getByRole } = render(<Button size="inline" variant="link">Try again</Button>);
    expect(getByRole("button").className).not.toContain("pointer:coarse");
  });
});
