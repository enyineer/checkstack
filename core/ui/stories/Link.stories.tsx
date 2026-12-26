import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { linkClass } from "../src/utils";

/**
 * `linkClass` is the one look of a text link: blue and underlined, always. Color
 * alone does not mark a link for everybody, and a hover underline never shows on
 * a touch screen.
 */
const meta: Meta = { title: "Foundations/Link" };

export default meta;
type Story = StoryObj;

export const InText: Story = {
  render: () => (
    <p className="max-w-md text-sm">
      The check failed on <a href="#checkout" className={linkClass}>Checkout API</a>. Read{" "}
      <a href="#guide" className={linkClass}>how to investigate a failing check</a> first, or{" "}
      <Button variant="link" size="inline">run it again</Button>.
    </p>
  ),
};

/** A button that navigates or acts like a link has the same look. */
export const AsButton: Story = {
  render: () => <Button variant="link">Open the check</Button>,
};
