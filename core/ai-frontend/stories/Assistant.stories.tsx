import type { Meta, StoryObj } from "@storybook/react";
import type { ReactNode } from "react";
import { ChangeList } from "../src/components/ChangeList";
import { ChatErrorNotice, ChatPausedNotice } from "../src/components/ChatNotice";
import { ChatList } from "../src/components/ChatList";
import { ChatSettings } from "../src/components/ChatSettings";

const nothing = () => {};

/** The narrowest phone, on an opaque card. */
const Phone = ({ children }: { children: ReactNode }) => (
  <div className="w-full max-w-80 rounded-lg border border-border bg-card p-2">{children}</div>
);

/** Parts of the assistant that do not need a server. */
const meta: Meta = {
  title: "Assistant/Chat",
  parameters: { layout: "padded" },
  globals: { viewport: { value: "phone" } },
};
export default meta;
type Story = StoryObj;

/** One message under the question: the whole reason, and a way on. */
export const AnswerFailed: Story = {
  render: () => (
    <Phone>
      <ChatErrorNotice
        error="The AI connection answered with an error (HTTP 400): The request is longer than this model can read."
        canRetry
        onRetry={nothing}
      />
    </Phone>
  ),
};

/** The failed answer already changed something, so the question is not sent again. */
export const AnswerFailedAfterAChange: Story = {
  render: () => (
    <Phone>
      <ChatErrorNotice error="Checkstack cannot be reached." canRetry={false} onRetry={nothing} />
    </Phone>
  ),
};

export const Paused: Story = {
  render: () => (
    <Phone>
      <ChatPausedNotice onResume={nothing} />
    </Phone>
  ),
};

/** Old and new below each other; a script is compared line by line. */
export const ProposedChange: Story = {
  render: () => (
    <Phone>
      <ChangeList
        changes={[
          { label: "Runs every", before: "1 minute", after: "2 minutes" },
          { label: "Description", after: "Watches the checkout" },
          { label: "Script", before: "exit 1", after: "curl -f $URL\nexit 0", multiline: true },
        ]}
      />
    </Phone>
  ),
};

/** One line on a phone; it opens the three selects. */
export const Settings: Story = {
  render: () => (
    <Phone>
      <ChatSettings
        compact
        connections={[{ value: "c1", label: "Company AI in the Berlin data center" }]}
        connectionId="c1"
        onConnectionChange={nothing}
        models={["gpt-5-mini", "gpt-5"]}
        model="gpt-5-mini"
        onModelChange={nothing}
        permissionMode="approve"
        onPermissionModeChange={nothing}
      />
    </Phone>
  ),
};

/** The chats, with some that an older version archived. */
export const Chats: Story = {
  render: () => (
    <Phone>
      <ChatList
        chats={[
          { id: "1", title: "Why is checkout slow since the release on Tuesday evening" },
          { id: "2", title: null },
        ]}
        loading={false}
        archivedChats={[{ id: "3", title: "Backups" }]}
        onReload={nothing}
        activeId="1"
        onOpen={nothing}
        onNew={nothing}
        onDelete={nothing}
        onRestore={nothing}
      />
    </Phone>
  ),
};
