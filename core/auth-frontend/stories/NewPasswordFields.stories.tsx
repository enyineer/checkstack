import type { Meta, StoryObj } from "@storybook/react";
import { Button, Card, CardContent } from "@checkstack/ui";
import {
  NewPasswordFields,
  useNewPassword,
} from "../src/components/NewPasswordFields";

/**
 * Where somebody chooses a new password. The rules are a list that ticks while
 * they type; what is still missing turns red once they try to go on.
 */
const meta: Meta<typeof NewPasswordFields> = {
  title: "Auth/New password",
  component: NewPasswordFields,
  parameters: { layout: "padded" },
};
export default meta;

/** The story has no form errors of its own. */
const noError = (_id: string): string | undefined => undefined;

function Example({
  password = "",
  confirm,
}: {
  password?: string;
  confirm?: string;
}) {
  const live = useNewPassword(
    confirm === undefined ? {} : { confirmId: "confirmPassword" },
  );
  const untouched = live.password === "" && live.confirm === "";
  const field = untouched ? { ...live, password, confirm: confirm ?? "" } : live;
  return (
    <Card className="w-full max-w-md">
      <CardContent className="pt-4">
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            live.check();
          }}
        >
          <NewPasswordFields field={field} errorOf={noError} />
          <Button type="submit">Save password</Button>
        </form>
      </CardContent>
    </Card>
  );
}

const submitted: NonNullable<StoryObj["play"]> = ({ canvasElement }) => {
  canvasElement.querySelector("form")?.requestSubmit();
};

/** Nothing typed yet: what will be asked for. */
export const Empty: StoryObj = { render: () => <Example /> };

/** Two of four rules are met. */
export const Typing: StoryObj = { render: () => <Example password="Horse" /> };

/** Somebody tried to go on: the missing rules are marked. */
export const RulesMissing: StoryObj = {
  render: () => <Example password="Horse" />,
  play: submitted,
};

/** The repeated password is a different one. */
export const Different: StoryObj = {
  render: () => <Example password="Horse42battery" confirm="Horse43" />,
};
