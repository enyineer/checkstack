import type { Meta, StoryObj } from "@storybook/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../src/components/Button";
import { ConfirmProvider, useConfirm, type ConfirmHelpers } from "../src/components/ConfirmProvider";
import { pressInDialog, pressToOpen } from "./support/play";

const meta: Meta<typeof ConfirmProvider> = {
  title: "Components/Overlays/ConfirmProvider",
  component: ConfirmProvider,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof ConfirmProvider>;

const Demo = () => {
  const { confirmAction } = useConfirm();
  const [answer, setAnswer] = useState<string>("Nothing asked yet");
  return (
    <div className="space-y-3">
      <Button
        variant="secondary"
        onClick={async () => {
          const confirmed = await confirmAction({
            action: "publish",
            type: "status page",
            name: "Acme status",
            effect: "Everyone with the link can then open it.",
          });
          setAnswer(confirmed ? "Confirmed" : "Canceled");
        }}
      >
        Publish
      </Button>
      <p className="text-sm text-muted-foreground">{answer}</p>
    </div>
  );
};

/** `await confirmAction({ ... })` resolves with the answer. */
export const Default: Story = {
  render: () => (
    <ConfirmProvider>
      <Demo />
    </ConfirmProvider>
  ),
  play: pressToOpen({ name: "Publish" }),
};

/** Asks as soon as the story opens, so the dialog itself is what the story shows. */
const AskOnOpen = ({ ask, label }: { ask: (confirm: ConfirmHelpers) => unknown; label: string }) => {
  const confirm = useConfirm();
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void ask(confirm);
  }, [ask, confirm]);
  return (
    <Button variant="secondary" onClick={() => void ask(confirm)}>
      {label}
    </Button>
  );
};

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 1500));

/** `confirmDelete`: the name in the title, what is lost, the same verb on the red button. */
export const Delete: Story = {
  render: () => (
    <AskOnOpen
      label="Delete team"
      ask={({ confirmDelete }) =>
        confirmDelete({
          type: "team",
          name: "Payments",
          loses: "Its 4 members lose the access it gives them.",
          run: later,
        })
      }
    />
  ),
};

/** A long name wraps and stays clear of the close button. */
export const DeleteLongName: Story = {
  render: () => (
    <AskOnOpen
      label="Delete health check"
      ask={({ confirmDelete }) =>
        confirmDelete({
          type: "health check",
          name: "checkout-api-production-eu-central-1-availability",
          loses: "Its runs and rules are deleted.",
        })
      }
    />
  ),
};

/** `typeToConfirm`: for what takes a lot with it. The name is asked for once, here. */
export const DeleteTypedName: Story = {
  render: () => (
    <AskOnOpen
      label="Delete system"
      ask={({ confirmDelete }) =>
        confirmDelete({
          type: "system",
          name: "checkout",
          loses: "Its history goes with it.",
          details: (
            <ul className="list-disc space-y-1 pl-5">
              <li>3 health checks run on it</li>
              <li>1 status page shows it</li>
            </ul>
          ),
          typeToConfirm: true,
        })
      }
    />
  ),
};

/** `confirmAction` with an action where nothing is lost: an info sign and the dark button. */
export const Resolve: Story = {
  render: () => (
    <AskOnOpen
      label="Resolve incident"
      ask={({ confirmAction }) =>
        confirmAction({
          action: "resolve",
          type: "incident",
          name: "Checkout is slow",
          effect: "Its 12 followers are told that it is over.",
        })
      }
    />
  ),
};

/** `confirmAction` with an action that ends something: red. */
export const Revoke: Story = {
  render: () => (
    <AskOnOpen
      label="Revoke token"
      ask={({ confirmAction }) =>
        confirmAction({
          action: "revoke",
          type: "token",
          name: "deploy pipeline",
          effect: "Scripts that use it stop working at once.",
        })
      }
    />
  ),
};

/** The reader takes rights away from themselves: a warning, not red. */
export const Lower: Story = {
  render: () => (
    <AskOnOpen
      label="Lower role"
      ask={({ confirmAction }) =>
        confirmAction({
          action: "lower",
          type: "role",
          name: "your own team's role",
          effect: "You cannot restore it yourself.",
        })
      }
    />
  ),
};

/** A value that is shown once was not copied: going back is the main answer. */
export const CloseUncopied: Story = {
  render: () => (
    <AskOnOpen
      label="Close"
      ask={({ confirmAction }) =>
        confirmAction({
          action: "closeUncopied",
          name: "the token",
          effect: "You will not see it again. If you did not save it, you need a new one.",
        })
      }
    />
  ),
};

/** The work failed: the dialog stays, says why, and the button works again. */
export const DeleteFailed: Story = {
  render: () => (
    <AskOnOpen
      label="Delete team"
      ask={({ confirmDelete }) =>
        confirmDelete({
          type: "team",
          name: "Payments",
          loses: "Its 4 members lose the access it gives them.",
          run: async () => {
            throw new Error("Payments still owns 2 systems. Give them to another team first.");
          },
        })
      }
    />
  ),
  play: pressInDialog({ name: "Delete team", shows: /still owns 2 systems/ }),
};

/** `confirmDiscard`: staying is the main answer, so it is the filled, focused button. */
export const Discard: Story = {
  render: () => (
    <AskOnOpen label="Close editor" ask={({ confirmDiscard }) => confirmDiscard()} />
  ),
};
