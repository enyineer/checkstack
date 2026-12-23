import type { Meta, StoryObj } from "@storybook/react";
import { GithubIcon, GitlabIcon } from "../src/components/BrandIcon";

/**
 * Brand marks shipped as inline SVGs (lucide no longer has brand icons). They
 * take `className` like a lucide icon and inherit the text colour.
 */
const meta: Meta = {
  title: "Components/Display/BrandIcon",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Marks: Story = {
  render: () => (
    <div className="flex items-center gap-6 text-foreground">
      <span className="inline-flex items-center gap-2 text-sm">
        <GithubIcon className="h-6 w-6" /> GitHub
      </span>
      <span className="inline-flex items-center gap-2 text-sm">
        <GitlabIcon className="h-6 w-6" /> GitLab
      </span>
    </div>
  ),
};

export const InheritsTextColour: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <GithubIcon className="h-5 w-5" /> Muted text
      </span>
      <span className="flex items-center gap-2 text-sm text-link">
        <GitlabIcon className="h-5 w-5" /> Link text
      </span>
    </div>
  ),
};
