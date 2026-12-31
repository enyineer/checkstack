import type { Meta, StoryObj } from "@storybook/react";
import { userEvent, within } from "storybook/test";
import { Button } from "../src/components/Button";
import { FormError } from "../src/components/FormError";
import { FormRow } from "../src/components/FormRow";
import { Input } from "../src/components/Input";
import { Label } from "../src/components/Label";
import { useFormErrors } from "../src/hooks/useFormErrors";

const meta: Meta<typeof FormError> = {
  title: "Components/Forms/FormError",
  component: FormError,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof FormError>;

export const Default: Story = {
  render: () => <FormError>Enter a name.</FormError>,
};

// Renders nothing when there is no message, so callers can pass a
// possibly-undefined error without a surrounding conditional.
export const Empty: Story = {
  render: () => (
    <div>
      <FormError>{undefined}</FormError>
      <span className="text-sm text-muted-foreground">(no error shown)</span>
    </div>
  ),
};

// Canonical wiring: input -> error via `aria-describedby`, `role="alert"`.
export const WiredToField: Story = {
  render: () => (
    <div className="space-y-2 max-w-sm">
      <Label htmlFor="port" required>
        Port
      </Label>
      <Input id="port" invalid aria-describedby="port-error" defaultValue="-1" />
      <FormError id="port-error">Port must be between 1 and 65535.</FormError>
    </div>
  ),
};

/** `live={false}`: an error VALUE in a table cell, not announced as an alert. */
export const InlineValue: Story = {
  render: () => <FormError live={false}>connection refused</FormError>,
};

function SubscribeForm() {
  const errors = useFormErrors();
  return (
    <form
      className="max-w-sm space-y-4"
      {...errors.formProps({ onSubmit: (event) => event.preventDefault() })}
    >
      <FormRow label="Name" htmlFor="sub-name" required error={errors.errorOf("sub-name")}>
        <Input id="sub-name" required invalid={errors.errorOf("sub-name") !== undefined} />
      </FormRow>
      <FormRow label="Email" htmlFor="sub-email" required error={errors.errorOf("sub-email")}>
        <Input
          id="sub-email"
          type="email"
          required
          defaultValue="not a mail"
          invalid={errors.errorOf("sub-email") !== undefined}
        />
      </FormRow>
      <Button type="submit">Subscribe</Button>
    </form>
  );
}

/** `useFormErrors`: what a hand-written form says after a submit, in our words, never the browser's bubble. */
export const AfterFailedSubmit: Story = {
  render: () => <SubscribeForm />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Subscribe" }));
  },
};
