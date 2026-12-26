import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  guestPersona,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  StatusPageApi,
  statusPageAccess,
  type SubscribeResult,
  type SubscriptionLinkResult,
} from "@checkstack/status-page-common";
import { PublicPagesClosed } from "../public-kit/PublicShell";
import { PublicStatusPageView } from "./PublicStatusPage";

/** Opens an address like a browser does (the test DOM starts at about:blank). */
const visit = (path: string) => {
  const dom = (globalThis as { happyDOM?: { setURL: (url: string) => void } }).happyDOM;
  dom?.setURL(`https://status.example.com${path}`);
};
beforeEach(() => visit("/"));
afterEach(() => cleanup());

/** Anonymous visitors hold the published-page rule by default. */
const anonymous = () =>
  guestPersona({ rules: [statusPageAccess.published.qualifiedId] });

const PAGE = {
  slug: "acme",
  title: "Acme status",
  theme: { mode: "auto" as const },
  blocks: [{ id: "b1", type: "text", data: { body: "Hello" } }],
  overallStatus: { status: "operational" as const, label: "All systems operational" },
  emailSubscriptionsEnabled: true,
  emailConfirmationRequired: true,
  subscribableSystems: [{ id: "sys-1", name: "Payments" }],
  subscriptionCategories: [
    { id: "incident.incidents", label: "Incidents", defaultEnabled: true },
  ],
  generatedAt: "2026-01-01T00:00:00.000Z",
  rendererRemotes: [],
};

function open({
  page = PAGE,
  subscribe,
  verify,
  unsubscribe,
}: {
  page?: Partial<typeof PAGE> | null;
  subscribe?: () => Promise<SubscribeResult>;
  verify?: () => Promise<SubscriptionLinkResult>;
  unsubscribe?: () => Promise<SubscriptionLinkResult>;
} = {}) {
  return renderPlugin({
    ui: <PublicStatusPageView slug="acme" />,
    as: anonymous(),
    apis: [
      mockApi(StatusPageApi, {
        getPublishedStatusPage: async () => (page === null ? null : { ...PAGE, ...page }),
        ...(subscribe ? { subscribeToStatusPage: subscribe } : {}),
        ...(verify ? { verifyStatusPageSubscription: verify } : {}),
        ...(unsubscribe ? { unsubscribeFromStatusPage: unsubscribe } : {}),
      }),
    ],
  });
}

const refuse = async (): Promise<never> => {
  throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
};

describe("Public status page", () => {
  it("reads the page for an anonymous visitor, and shows a failed read as an error", async () => {
    let calls = 0;
    const view = await renderPlugin({
      ui: <PublicStatusPageView slug="acme" />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedStatusPage: async () => {
            calls++;
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("This status page is not available right now.")).toBeTruthy();
    // The harness signs nobody in, and a public page tells even insiders nothing.
    expect(view.container.textContent).not.toContain("backend down");
    expect(view.queryByRole("button", { name: "Details" })).toBeNull();
    expect(view.queryByText("Status page not found")).toBeNull();
    expect(calls).toBeGreaterThan(0);
  });

  it("asks to sign in, not to try again, when the server refuses visitors", async () => {
    visit("/statuspage/view/acme");
    const view = await renderPlugin({
      ui: <PublicStatusPageView slug="acme" />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedStatusPage: async () => {
            throw Object.assign(new Error("Anonymous access not permitted"), { code: "FORBIDDEN" });
          },
        }),
      ],
    });
    const link = await view.findByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/auth/login?returnTo=%2Fstatuspage%2Fview%2Facme");
    expect(view.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(view.container.textContent).not.toContain("not permitted");
  });

  it("asks to sign in without a call when public pages are switched off", async () => {
    const view = await renderPlugin({
      ui: <PublicStatusPageView slug="acme" />,
      as: guestPersona(),
      apis: [mockApi(StatusPageApi, {})],
    });
    expect(await view.findByText("Sign in to see status pages")).toBeTruthy();
    expect(view.queryByText("Status page not found")).toBeNull();
    expect(view.calls).toEqual([]);
  });

  it("offers no sign-in on a custom domain, which serves no sign-in page", async () => {
    const view = await renderPlugin({ ui: <PublicPagesClosed customDomain />, as: guestPersona(), apis: [] });
    expect(await view.findByText("This address is not open to the public")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/sign in/i);
    expect(view.queryByRole("link")).toBeNull();
  });

  it("claims no status on a page without content", async () => {
    const view = await open({ page: { blocks: [] } });
    expect(await view.findByText("Nothing here yet")).toBeTruthy();
    expect(view.queryByText("All systems operational")).toBeNull();
  });

  it("says so when a block cannot be shown, instead of leaving it out", async () => {
    const view = await open({
      page: { blocks: [{ id: "b1", type: "gone.widget", data: { body: "x" } }] },
    });
    expect(await view.findByText("This part of the page is not available right now.")).toBeTruthy();
  });
});

describe("subscribing by email", () => {
  const submit = async ({ view, email }: { view: Awaited<ReturnType<typeof open>>; email: string }) => {
    const field = await view.findByLabelText(/^Email/);
    // Under Bun, react-dom loads before happy-dom registers, so React sees a
    // value change on keyup: focus first and finish with a keyup.
    act(() => {
      field.focus();
      fireEvent.focusIn(field);
    });
    fireEvent.change(field, { target: { value: email } });
    fireEvent.keyUp(field);
    fireEvent.click(view.getByRole("button", { name: "Subscribe" }));
  };

  it("names a missing and a wrong address in our words, without a call", async () => {
    const view = await open();
    await submit({ view, email: "" });
    expect(await view.findByText("Enter an email.")).toBeTruthy();
    await submit({ view, email: "nobody" });
    expect(await view.findByText("Enter an email address, e.g. name@example.com.")).toBeTruthy();
    expect(view.calls.map((call) => call.procedure)).not.toContain("subscribeToStatusPage");
  });

  it("asks to look into the inbox only when the server took it", async () => {
    const view = await open({ subscribe: async () => ({ ok: true }) });
    await submit({ view, email: "a@example.com" });
    expect(await view.findByText("Check your inbox")).toBeTruthy();
    expect(view.calls.find((call) => call.procedure === "subscribeToStatusPage")?.input).toEqual({
      slug: "acme",
      email: "a@example.com",
      categories: ["incident.incidents"],
    });
  });

  it("promises no mail when the page needs no confirmation", async () => {
    const view = await open({
      page: { emailConfirmationRequired: false },
      subscribe: async () => ({ ok: true }),
    });
    await submit({ view, email: "a@example.com" });
    expect(await view.findByText("You are subscribed.")).toBeTruthy();
    expect(view.container.textContent).not.toContain("inbox");
  });

  it("never thanks for a failed request, shows no raw error and keeps the address", async () => {
    const view = await open({ subscribe: refuse });
    await submit({ view, email: "a@example.com" });
    expect(await view.findByText("You are not subscribed yet.")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/inbox|ECONNREFUSED|10\.0\.0\.7/);
    const field = view.getByLabelText(/^Email/);
    expect(field instanceof HTMLInputElement && field.value).toBe("a@example.com");
  });

  it("says when there were too many requests", async () => {
    const view = await open({ subscribe: async () => ({ ok: false, reason: "tryLater" }) });
    await submit({ view, email: "a@example.com" });
    expect(await view.findByText("There were too many requests. Try again later.")).toBeTruthy();
  });
});

describe("links from subscription mails", () => {
  it("confirms once and takes the secret out of the address", async () => {
    visit("/view/acme?verify=t-1");
    const view = await open({ verify: async () => ({ ok: true }) });
    expect(await view.findByText("Your subscription is confirmed.")).toBeTruthy();
    await waitFor(() => expect(globalThis.location.search).toBe(""));
    expect(
      view.calls.filter((call) => call.procedure === "verifyStatusPageSubscription"),
    ).toHaveLength(1);
  });

  it("does not claim success for an unknown link or a server that failed", async () => {
    visit("/view/acme?verify=t-1");
    const unknown = await open({ verify: async () => ({ ok: false, reason: "unknown" }) });
    expect(await unknown.findByText("This link is no longer valid.")).toBeTruthy();
    cleanup();

    visit("/view/acme?unsubscribe=t-1");
    const failed = await open({ unsubscribe: refuse });
    expect(await failed.findByText("You are still subscribed.")).toBeTruthy();
    expect(failed.container.textContent).not.toMatch(/unsubscribed|ECONNREFUSED/);
    // The link is kept, so "Try again" and a reload still have it.
    expect(globalThis.location.search).toBe("?unsubscribe=t-1");
    expect(failed.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("unsubscribes even when the page is gone", async () => {
    visit("/view/acme?unsubscribe=t-1");
    const view = await open({ page: null, unsubscribe: async () => ({ ok: true }) });
    expect(await view.findByText("You are unsubscribed.")).toBeTruthy();
    expect(view.getByText("Status page not found")).toBeTruthy();
  });
});

describe("the kinds of update a visitor can pick", () => {
  it("are ticked when the page offers only kinds that are off by default", async () => {
    const view = await open({
      page: {
        subscriptionCategories: [
          { id: "healthcheck.health", label: "Status changes", defaultEnabled: false },
        ],
      },
    });
    const box = await view.findByRole("checkbox", { name: "Status changes" });
    expect(box.getAttribute("aria-checked") ?? String((box as HTMLInputElement).checked)).toBe("true");
  });
});
