import type { Meta, StoryObj } from "@storybook/react";
import { ErrorDetailsProvider } from "../src/components/errorDetails";
import { QueryErrorState } from "../src/components/QueryErrorState";

const meta: Meta<typeof QueryErrorState> = {
  title: "Components/Feedback/QueryErrorState",
  component: QueryErrorState,
  tags: ["autodocs"],
  // Signed-in people may read the raw text; `PublicPage` shows the other side.
  decorators: [
    (Story, { parameters }) => (
      <ErrorDetailsProvider show={parameters.publicPage !== true}>
        <Story />
      </ErrorDetailsProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof QueryErrorState>;

const onRetry = () => {
  // Wires up to a real refetch() in the app.
  console.log("try again clicked");
};
const http = ({ status, message }: { status: number; message: string }) =>
  Object.assign(new Error(message), { status });

/** A fault of the server. The raw text is folded away under "Details". */
export const ServerError: Story = {
  args: {
    error: http({ status: 500, message: 'relation "systems" does not exist' }),
    resource: "systems",
    onRetry,
  },
};

/** No answer at all. The app asks again by itself; the button asks at once. */
export const NotReachable: Story = {
  args: { error: new TypeError("Failed to fetch"), resource: "systems", onRetry },
};

/** A sentence the server wrote for people stays as it is. */
export const OwnSentence: Story = {
  args: {
    error: http({ status: 400, message: "The time range is longer than 90 days." }),
    resource: "logs",
    onRetry,
  },
};

/** A refusal is not a failure: the way back, and no button that cannot help. */
export const NotAllowed: Story = {
  args: { error: http({ status: 403, message: "Forbidden" }), resource: "incident", onRetry },
};

/** A public page: neutral words and never any details. */
export const PublicPage: Story = {
  parameters: { publicPage: true },
  args: {
    error: http({ status: 500, message: "Internal Server Error" }),
    title: "This status page is not available right now.",
    onRetry,
  },
};

/** No answer on a public page: it does not name the product. */
export const PublicPageNotReachable: Story = {
  parameters: { publicPage: true },
  args: {
    error: new TypeError("Failed to fetch"),
    title: "This status page is not available right now.",
    onRetry,
  },
};

/** `compact`: one line with an inline "Try again", for a popover, a picker or a card row. */
export const Compact: Story = {
  args: {
    compact: true,
    resource: "teams",
    error: http({ status: 500, message: "Internal Server Error" }),
    onRetry,
  },
};

/** `compact` for a refusal. */
export const CompactNotAllowed: Story = {
  args: {
    compact: true,
    resource: "teams",
    error: http({ status: 403, message: "Forbidden" }),
  },
};

/** `hint`: what the failure means for the rest of the page. */
export const WithHint: Story = {
  args: {
    compact: true,
    resource: "alerts",
    hint: "The status reflects health checks only.",
    error: http({ status: 500, message: "Internal Server Error" }),
    onRetry,
  },
};
