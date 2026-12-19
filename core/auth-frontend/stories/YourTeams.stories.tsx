import type { Meta, StoryObj } from "@storybook/react";
import { YourTeamsList } from "../src/components/YourTeamsCard";

/**
 * The read-only "Your teams" block on Profile: team names and the person's role
 * in each. A plain member gets no Teams and access page, so this is where they
 * see their teams.
 */
const meta: Meta<typeof YourTeamsList> = {
  title: "Auth/Your teams",
  component: YourTeamsList,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof YourTeamsList>;

/** A plain member: roles only, no link to manage anything. */
export const MemberOnly: Story = {
  args: {
    teams: [
      { id: "t1", name: "Payments", role: "member" },
      { id: "t2", name: "Platform", role: "member" },
    ],
  },
};

/** A team manager also gets the link to Teams and access. */
export const WithManagerRole: Story = {
  args: {
    teams: [
      { id: "t1", name: "Payments", role: "manager" },
      { id: "t2", name: "Platform", role: "member" },
    ],
    canManageTeams: true,
  },
};

/** Not in any team. */
export const NoTeams: Story = {
  args: { teams: [] },
};
