import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "../src/components/Button";
import { Toast } from "../src/components/Toast";
import { ToastProvider, useToast } from "../src/components/ToastProvider";
import { press } from "./support/play";

const meta: Meta = {
  title: "Components/Feedback/Toast",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const Demo = () => {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => toast.success("Saved successfully.")}>
        Success
      </Button>
      <Button variant="secondary" onClick={() => toast.info("Reload to see updates.")}>
        Info
      </Button>
      <Button variant="secondary" onClick={() => toast.warning("Token expires in 24h.")}>
        Warning
      </Button>
      <Button variant="destructive" onClick={() => toast.error("Probe failed.")}>
        Error
      </Button>
    </div>
  );
};

export const Triggers: Story = {
  render: () => <Demo />,
  play: press({ name: ["Success", "Info", "Warning", "Error"], shows: "Probe failed." }),
};

/**
 * The app mounts one `ToastProvider` at its root (the Storybook preview does
 * too). Components call `useToast()` under it.
 */
export const WithProvider: Story = {
  render: () => (
    <ToastProvider>
      <Demo />
    </ToastProvider>
  ),
  play: press({ name: "Success", shows: "Saved successfully." }),
};

/** A 200-letter address without a space: it wraps inside the card and the close button stays on it. */
export const LongAddress: Story = {
  render: () => (
    <div className="max-w-md space-y-2">
      <Toast
        id="long-address"
        variant="error"
        duration={0}
        onDismiss={() => {}}
        message={`Could not reach https://${"a".repeat(200)}.example.com`}
      />
      <Toast id="short" variant="success" duration={0} onDismiss={() => {}} message="Changes saved." />
    </div>
  ),
};
