import type { Meta, StoryObj } from "@storybook/react";
import { HoverFlyout } from "../src/components/HoverFlyout";
import { hoverToOpen } from "./support/play";

const meta: Meta<typeof HoverFlyout> = {
  title: "Components/Navigation/HoverFlyout",
  component: HoverFlyout,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof HoverFlyout>;

const linkClass = "flex min-h-[30px] items-center rounded px-2 text-sm hover:bg-hover";

/** Hover or Tab to the entry; clicking a link closes the flyout. */
export const RailEntry: Story = {
  render: () => (
    <div className="h-48 w-[88px]">
      <HoverFlyout
        ariaLabel="Systems"
        heading="Systems"
        trigger={
          <a href="#systems" className="flex min-h-[52px] w-[76px] items-center justify-center rounded text-sm hover:bg-hover">
            Systems
          </a>
        }
      >
        <a href="#map" role="menuitem" className={linkClass}>
          Dependency map
        </a>
        <a href="#groups" role="menuitem" className={linkClass}>
          Groups
        </a>
        <a href="#environments" role="menuitem" className={linkClass}>
          Environments
        </a>
      </HoverFlyout>
    </div>
  ),
  play: hoverToOpen({ name: "Systems", role: "link" }),
};
