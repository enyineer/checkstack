import type { Meta, StoryObj } from "@storybook/react";
import { DynamicIcon } from "../src/components/DynamicIcon";
import RegistryIcon from "../src/components/iconRegistry";

const meta: Meta<typeof DynamicIcon> = {
  title: "Components/Display/DynamicIcon",
  component: DynamicIcon,
  tags: ["autodocs"],
  decorators: [
    (Story, { name }) => (
      <figure className="flex flex-wrap items-center gap-3">
        <Story />
        <figcaption className="text-xs text-muted-foreground">{name}</figcaption>
      </figure>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof DynamicIcon>;

export const Named: Story = {
  args: { name: "HeartPulse", className: "h-8 w-8 text-primary" },
};

export const PluginSvg: Story = {
  args: {
    name: {
      svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M8 12l3 3 5-6" stroke="white" stroke-width="2" fill="none"/></svg>',
    },
    className: "h-8 w-8 text-primary",
  },
};

export const PluginUrl: Story = {
  args: { name: { url: "/favicon.svg" }, className: "h-8 w-8" },
};

export const UnsafeSvgIsStripped: Story = {
  args: {
    name: {
      svg: '<svg viewBox="0 0 24 24" onload="alert(1)"><script>alert(1)</script><rect width="24" height="24" fill="currentColor"/></svg>',
    },
    className: "h-8 w-8 text-destructive",
  },
};

export const Fallback: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <DynamicIcon name={undefined} className="h-6 w-6" />
      <span className="text-sm text-muted-foreground">
        Falls back to <code>Settings</code> when no name is given.
      </span>
    </div>
  ),
};

export const Gallery: Story = {
  render: () => (
    <div className="grid grid-cols-6 gap-4">
      {[
        "AlertCircle",
        "Activity",
        "Bell",
        "Cloud",
        "Database",
        "Heart",
        "ShieldCheck",
        "Server",
        "Terminal",
        "Settings",
        "Wrench",
        "Zap",
      ].map((name) => (
        <div key={name} className="flex flex-col items-center gap-2 text-xs">
          <DynamicIcon name={name as never} className="h-6 w-6" />
          <span className="text-muted-foreground">{name}</span>
        </div>
      ))}
    </div>
  ),
};

/**
 * The lazily loaded renderer behind `DynamicIcon`. Pages use `DynamicIcon`,
 * which loads this module on demand; an unknown name falls back to `Settings`.
 */
export const Registry: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <RegistryIcon name="Server" className="h-6 w-6" />
      <RegistryIcon name="Database" className="h-6 w-6" />
      <RegistryIcon name="Globe" className="h-6 w-6" />
    </div>
  ),
};
