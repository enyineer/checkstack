import type { Meta, StoryObj } from "@storybook/react";
import { Breadcrumb } from "../src/components/Breadcrumb";

const meta: Meta<typeof Breadcrumb> = {
  title: "Components/Navigation/Breadcrumb",
  component: Breadcrumb,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Breadcrumb>;

const FOUR_LEVELS = [
  { label: "Settings", to: "/settings" },
  { label: "Organization" },
  { label: "Secrets", to: "/settings/secrets" },
  { label: "PAYMENTS_GATEWAY_PRODUCTION_API_TOKEN_EU_CENTRAL" },
];

/** From `md` up the whole trail; below it one back link to the page above. */
export const FourLevels: Story = {
  render: () => <Breadcrumb items={FOUR_LEVELS} />,
};

/** Open it at 320 px: only "Secrets" with a back arrow is left. */
export const FourLevelsPhone: Story = {
  parameters: { viewport: { defaultViewport: "mobile1" } },
  render: () => (
    <div className="w-[320px]">
      <Breadcrumb items={FOUR_LEVELS} />
    </div>
  ),
};

/** A system in several groups: the other groups are behind "+2". */
export const MoreParents: Story = {
  render: () => (
    <Breadcrumb
      items={[
        { label: "Systems", to: "/systems" },
        {
          label: "Payments",
          to: "/systems?group=1",
          more: [
            { label: "Checkout", to: "/systems?group=2" },
            { label: "Platform", to: "/systems?group=3" },
          ],
        },
        { label: "Payments API" },
      ]}
    />
  ),
};
