import type { Meta, StoryObj } from "@storybook/react";
import { TourChapterListView } from "../src/tour/TourChapterListView";
import { TourChapterShell } from "../src/tour/TourChapterShell";
import { TourHelpMenuSectionView } from "../src/tour/TourHelpMenuSectionView";
import { TourPromptView } from "../src/tour/TourPromptView";
import { TourStepView } from "../src/tour/TourStepView";
import { TourWelcomeCardView } from "../src/tour/TourWelcomeCardView";
import type {
  ChapterCardData,
  PromptItemData,
  StepViewData,
} from "../src/tour/view-types";

/**
 * The welcome tour surfaces, as pure views fed with plain data (the
 * containers resolve the same data from the person's access). Every surface
 * declares its own opaque background, so it reads on any page.
 */
const meta: Meta = {
  title: "Tour/Welcome tour",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const noop = (): void => {};

const chapters: ChapterCardData[] = [
  {
    id: "tips.first-steps",
    title: "First steps",
    promise: "Three steps to bring Checkstack to life.",
    level: "edit",
    state: "new",
  },
  {
    id: "incident.respond",
    title: "Incidents",
    promise: "Follow what is broken, and declare incidents and keep people informed.",
    level: "operate",
    state: "new",
  },
  {
    id: "catalog.systems",
    title: "Systems",
    promise: "Find a system and see how it is doing.",
    level: "view",
    viewOnly: true,
    state: "seen",
  },
  {
    id: "slo.objectives",
    title: "SLOs",
    promise: "See whether systems meet their targets.",
    level: "view",
    state: "done",
  },
];

const steps: StepViewData[] = [
  {
    id: "declare",
    title: "Declare an incident",
    text: "Incidents are opened by people, not automatically. Give it a title, a severity and the systems it affects.",
    canOpen: false,
    hasAnchor: true,
    action: { label: "Open incidents" },
    done: true,
  },
  {
    id: "update",
    title: "Post updates",
    text: "Add an update whenever something changes, so everyone follows along without asking.",
    canOpen: true,
    hasAnchor: true,
  },
  {
    id: "resolve",
    title: "Resolve it",
    text: "Resolve the incident when the problem is over. The timeline stays as the record.",
    canOpen: false,
    hasAnchor: false,
  },
];

const promptItems: PromptItemData[] = [
  {
    chapterId: "incident.respond",
    title: "Incidents",
    promise: "Declare incidents and keep people informed.",
    reason: "gained-access",
  },
  {
    chapterId: "slo.objectives",
    title: "SLOs",
    promise: "See whether systems meet their targets.",
    reason: "new-chapter",
  },
];

/** The side panel the tour opens in: the chapter list. */
export const PanelChapterList: Story = {
  render: () => (
    <div className="w-[26rem] max-w-full rounded-md border border-border bg-card">
      <TourChapterListView
        chapters={chapters}
        onOpen={noop}
        heading="What you can do"
      />
    </div>
  ),
};

/** One chapter at the person's level, with an action they are allowed to try. */
export const PanelChapterSteps: Story = {
  render: () => (
    <div className="w-[26rem] max-w-full rounded-md border border-border bg-card">
      <TourChapterShell
        chapter={chapters[1]}
        doneCount={1}
        total={3}
        onBack={noop}
        onMarkDone={noop}
      >
        {steps.map((step, index) => (
          <TourStepView
            key={step.id}
            step={step}
            index={index}
            active={index === 1}
            onSelect={noop}
            onShow={noop}
            onOpen={noop}
            onAction={noop}
          />
        ))}
      </TourChapterShell>
    </div>
  ),
};

/**
 * The platform's First steps chapter: each step was contributed by the plugin
 * that owns it (systems, health checks, notifications), so a person sees only
 * the steps their own access allows.
 */
export const PanelFirstSteps: Story = {
  render: () => (
    <div className="w-[26rem] max-w-full rounded-md border border-border bg-card">
      <TourChapterShell
        chapter={chapters[0]}
        doneCount={1}
        total={3}
        onBack={noop}
        onMarkDone={noop}
      >
        {[
          {
            id: "add-system",
            title: "Add a system",
            text: "Register the first service you want to monitor. Everything else attaches to it.",
            canOpen: false,
            hasAnchor: true,
            action: { label: "Add a system" },
            done: true,
          },
          {
            id: "attach-check",
            title: "Attach a health check",
            text: "Create a health check and assign it to the system so Checkstack watches it.",
            // The action already goes there, so no second "Open it".
            canOpen: false,
            hasAnchor: true,
            action: { label: "Open health checks" },
          },
          {
            id: "connect-channel",
            title: "Connect a notification channel",
            text: "Link a channel such as email or chat so you hear about problems.",
            canOpen: true,
            hasAnchor: true,
          },
        ].map((step, index) => (
          <TourStepView
            key={step.id}
            step={step}
            index={index}
            active={index === 1}
            onSelect={noop}
            onShow={noop}
            onOpen={noop}
            onAction={noop}
          />
        ))}
      </TourChapterShell>
    </div>
  ),
};

/**
 * A viewer reads the same chapter without the action. The "You can view" badge
 * appears only when the person's access is limited; there is no level jargon.
 */
export const PanelChapterStepsReadOnly: Story = {
  render: () => (
    <div className="w-[26rem] max-w-full rounded-md border border-border bg-card">
      <TourChapterShell
        chapter={{ ...chapters[1], level: "view", viewOnly: true, promise: "Follow what is broken right now." }}
        total={2}
        onBack={noop}
        onMarkDone={noop}
      >
        {steps.slice(0, 2).map((step, index) => (
          <TourStepView
            key={step.id}
            step={{ ...step, action: undefined, done: undefined }}
            index={index}
            active={index === 0}
            onSelect={noop}
            onShow={noop}
            onOpen={noop}
            onAction={noop}
          />
        ))}
      </TourChapterShell>
    </div>
  ),
};

/** The first-sign-in card on Home. */
export const HomeWelcomeCard: Story = {
  render: () => (
    <div className="max-w-5xl">
      <TourWelcomeCardView
        chapters={chapters.slice(0, 3)}
        onShow={noop}
        onFullTour={noop}
        onNotNow={noop}
      />
    </div>
  ),
};

/** The "new for you" prompt, batching what became usable. */
export const NewForYouPrompt: Story = {
  render: () => <TourPromptView items={promptItems} onShow={noop} onLater={noop} onNeverAgain={noop} onDismiss={noop} />,
};

/** "Open the tour" in the account menu, new chapters counted. */
export const HelpMenuList: Story = {
  render: () => (
    <div
      role="menu"
      aria-label="Help menu"
      className="w-72 rounded-md border border-border bg-popover p-1 shadow-md"
    >
      <TourHelpMenuSectionView newCount={2} onOpenAll={noop} />
    </div>
  ),
};
