import type { Meta, StoryObj } from "@storybook/react";
import { MemoryRouter, Link } from "react-router";
import { CircleAlert, CircleCheck } from "lucide-react";
import { BackLink, Button, CardContent } from "@checkstack/ui";
import { AuthCardHeader } from "../src/components/AuthCardHeader";
import {
  AuthCardLoading,
  AuthFailure,
  AuthLandingCard,
  AuthMessageCard,
} from "../src/components/AuthLandingCard";

/**
 * The card of every page before the app: sign in, sign up, setup, reset and
 * consent. A card that only says something always has a way on.
 */
const meta: Meta<typeof AuthMessageCard> = {
  title: "Auth/Sign-in cards",
  component: AuthMessageCard,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof AuthMessageCard>;

/** Something is done, and one button goes on. */
export const Done: Story = {
  args: {
    icon: <CircleCheck className="h-5 w-5 text-success" />,
    title: "Your account is ready",
    description: "Sign in to continue.",
    action: <Button className="w-full">Sign in</Button>,
  },
};

/** Something does not work: how to get a new one, and the way back. */
export const DeadLink: Story = {
  args: {
    icon: <CircleAlert className="h-5 w-5 text-destructive" />,
    title: "This link has expired",
    description: "A reset link works for one hour. Request a new one.",
    action: <Button className="w-full">Request a new link</Button>,
    secondaryAction: (
      <BackLink asChild className="self-center">
        <Link to="/">Back to sign in</Link>
      </BackLink>
    ),
  },
};

/** A refused sign-in is an error, not a warning. */
export const Refused: StoryObj = {
  render: () => (
    <AuthLandingCard>
      <AuthCardHeader
        title="Sign in to your account"
        description="Enter your email and password."
      />
      <CardContent>
        <AuthFailure>Email or password is not right.</AuthFailure>
      </CardContent>
    </AuthLandingCard>
  ),
};

/** While the page reads what it needs. */
export const Loading: StoryObj = {
  render: () => <AuthCardLoading />,
};
