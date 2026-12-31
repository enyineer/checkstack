import type { Meta, StoryObj } from "@storybook/react";
import {
  SettingsPageContext,
  type SettingsPageView,
} from "@checkstack/frontend-api";
import {
  SettingsPageLayout,
  SettingsSection,
} from "../src/components/SettingsPageLayout";
import { Button } from "../src/components/Button";

const meta: Meta<typeof SettingsPageLayout> = {
  title: "Components/Layout/SettingsPageLayout",
  component: SettingsPageLayout,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof SettingsPageLayout>;

const tabsView: SettingsPageView = {
  pageId: "secrets",
  title: "Secrets",
  description:
    "One list for health checks, automations, integrations and GitOps providers.",
  layout: "tabs",
  sections: [
    { id: "list", label: "Secrets", href: "/settings/secrets/list" },
    { id: "storage", label: "Storage", href: "/settings/secrets/storage" },
  ],
  activeSectionId: "list",
};

/** Inside the settings shell: title, description and tabs from the descriptor. */
export const TabsPage: Story = {
  render: () => (
    <SettingsPageContext.Provider value={tabsView}>
      <SettingsPageLayout width="table" createAction={<Button>New secret</Button>}>
        <SettingsSection id="list">
          <p className="text-sm text-muted-foreground">The secrets table.</p>
        </SettingsSection>
      </SettingsPageLayout>
    </SettingsPageContext.Provider>
  ),
};

/** A stacked page: every visible section is a card. */
export const StackedSections: Story = {
  render: () => (
    <SettingsPageLayout
      title="Appearance"
      description="Theme, density and motion for this account."
    >
      <div className="space-y-4">
        <SettingsSection
          id="theme"
          title="Theme"
          description="Light, dark or follow the system."
        >
          <p className="text-sm text-muted-foreground">Theme picker.</p>
        </SettingsSection>
        <SettingsSection
          id="density"
          title="Density"
          actions={<Button variant="secondary">Reset</Button>}
        >
          <p className="text-sm text-muted-foreground">Density picker.</p>
        </SettingsSection>
      </div>
    </SettingsPageLayout>
  ),
};

/** One section: the page title says it, so the section draws no heading. */
export const LoneSection: Story = {
  render: () => (
    <SettingsPageLayout title="Password" description="Change your password.">
      <SettingsSection id="password" title="Password" description="Change your password.">
        <p className="text-sm text-muted-foreground">Two fields.</p>
      </SettingsSection>
    </SettingsPageLayout>
  ),
};

/** `keepTitle`: the title says something the page title does not. */
export const LoneSectionWithTitle: Story = {
  render: () => (
    <SettingsPageLayout title="Link requests">
      <SettingsSection id="history" title="Account history" keepTitle>
        <p className="text-sm text-muted-foreground">Nothing happened yet.</p>
      </SettingsSection>
    </SettingsPageLayout>
  ),
};
