import type { Meta, StoryObj } from "@storybook/react";
import { PageContextContext, type PageContextController } from "@checkstack/frontend-api/host";
import { AccessDenied, AccessDeniedPanel } from "../src/components/AccessDenied";
import { ClosedPageWayOut } from "../src/components/pageWayOut";

const noop = () => {};
const belowSettings: PageContextController = {
  value: {
    routeId: "secrets.home",
    path: "/settings/secrets",
    params: {},
    trail: ["Settings", "Secrets"],
    parentPage: { label: "Settings", to: "/settings" },
    subjects: [],
    hasContent: true,
  },
  setRouteLabel: noop,
  setInsertedCrumbs: noop,
  setSubjects: noop,
  setWithoutContent: noop,
};

const meta: Meta<typeof AccessDenied> = {
  title: "Components/Feedback/AccessDenied",
  component: AccessDenied,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof AccessDenied>;

/** Below a page header: the header already names the page. */
export const BelowAPageHeader: Story = {};

/** The whole screen (route guard, settings shell): it names the closed page. */
export const WholePage: Story = {
  args: {
    pageTitle: "Secrets",
    reason: "You need the right to manage secrets to open this page.",
    ask: "Ask an administrator or the team that owns it.",
  },
};

/** Below another page: it leads back there, because a closed page has no breadcrumbs. */
export const WithAWayBack: Story = {
  args: WholePage.args,
  decorators: [
    (Story) => (
      <PageContextContext.Provider value={belowSettings}>
        <Story />
      </PageContextContext.Provider>
    ),
  ],
};

/** Only the buttons of such a page: the page above, then Home. */
export const WaysOut: StoryObj = {
  render: () => (
    <PageContextContext.Provider value={belowSettings}>
      <div className="flex flex-wrap gap-2">
        <ClosedPageWayOut />
      </div>
    </PageContextContext.Provider>
  ),
};

export const WholePagePhone: Story = {
  args: WholePage.args,
  globals: { viewport: { value: "phone" } },
  render: (args) => (
    <div className="max-w-[320px]">
      <AccessDenied {...args} />
    </div>
  ),
};

/** One part of a page, where the rest of the page still shows (`QueryErrorState`). */
export const OnePart: Story = {
  render: () => (
    <AccessDeniedPanel
      reason="You need the right to view health checks to see this list."
      ask="Ask an administrator."
    />
  ),
};
