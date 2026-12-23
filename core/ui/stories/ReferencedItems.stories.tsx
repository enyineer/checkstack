import type { Meta, StoryObj } from "@storybook/react";
import { buildMentionMarkdown } from "@checkstack/common";
import {
  ReferencedItems,
  type ResolvedReference,
} from "../src/components/ReferencedItems";

const meta: Meta<typeof ReferencedItems> = {
  title: "Components/Display/ReferencedItems",
  component: ReferencedItems,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component:
          "Lists every record that a set of markdown documents mentions. The authored text is the source of truth; the host resolves each reference to a link and decides how it is rendered. Renders nothing when no reference resolves.",
      },
    },
  },
};

export default meta;
type Story = StoryObj<typeof ReferencedItems>;

const documents = [
  `Caused by ${buildMentionMarkdown({ type: "incident", id: "inc-1", label: "Checkout outage" })}.`,
  `Related maintenance ${buildMentionMarkdown({ type: "maintenance", id: "mnt-7", label: "Database upgrade" })}.`,
];

const resolve = (ref: {
  type: string;
  id: string;
  label: string;
}): ResolvedReference => ({
  type: ref.type,
  id: ref.id,
  label: ref.label,
  url: `/${ref.type}/${ref.id}`,
});

export const Default: Story = {
  args: {
    documents,
    resolve,
    renderLink: (reference) => (
      <a
        href={reference.url}
        className="rounded border border-border bg-card px-1.5 py-0.5 text-xs text-foreground underline"
      >
        {reference.label}
      </a>
    ),
  },
};

export const NothingResolved: Story = {
  name: "Nothing resolved (renders nothing)",
  parameters: {
    rendersNothing: "None of the mentioned records exists any more, so there is nothing to list.",
  },
  args: {
    documents,
    resolve: () => {
      return;
    },
    renderLink: () => null,
  },
};
