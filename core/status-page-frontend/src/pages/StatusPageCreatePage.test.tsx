import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  StatusPageApi,
  statusPageAccess,
  statusPageRoutes,
  type StatusPage,
} from "@checkstack/status-page-common";
import statusPagePlugin from "../index";
import { CREATE_FIELD_IDS } from "./status-page-create.logic";

afterEach(() => cleanup());

const MANAGE_PAGE = statusPageAccess.page.manage.qualifiedId;

const created: StatusPage = {
  id: "p-new",
  title: "Acme status",
  slug: "acme-status",
  visibility: "public",
  theme: { mode: "auto" },
  draftLayout: [],
  publishedLayout: null,
  published: false,
  publishedAt: null,
  customDomain: null,
  publishedEnvironmentIds: [],
  emailSubscriptionsEnabled: false,
  emailSubscribersHourlyQuota: 60,
  emailVerificationRequired: true,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

const renderCreate = ({
  createStatusPage = async () => created,
}: {
  createStatusPage?: () => Promise<StatusPage>;
} = {}) =>
  renderPlugin({
    plugin: statusPagePlugin,
    route: statusPageRoutes.routes.create,
    as: userPersona({ rules: [MANAGE_PAGE] }),
    // The ownership picker's team read is left unmocked: a global manager may
    // create without a team, so its failure never blocks the save.
    apis: [
      mockApi(StatusPageApi, {
        createStatusPage,
        listWidgetTypes: async () => ({ widgetTypes: [] }),
      }),
    ],
  });

const field = (id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw new Error(`no input #${id}`);
  return element;
};

/**
 * Type a title once the editor (not its access-loading state) is mounted.
 * Under Bun, react-dom loads before happy-dom registers, so React sees a value
 * change on keyup: focus first and finish with a keyup.
 */
const typeTitle = async ({
  view,
  value,
}: {
  view: Awaited<ReturnType<typeof renderCreate>>;
  value: string;
}) => {
  await view.findByLabelText(/^Title/);
  const input = field(CREATE_FIELD_IDS.title);
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
  });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input);
};

describe("StatusPageCreatePage", () => {
  it("renders the create editor with its sections and a live public address", async () => {
    const view = await renderCreate();
    await typeTitle({ view, value: "Acme Status" });
    expect(view.getByText("New status page")).toBeTruthy();
    expect(view.getAllByText("Basics").length).toBeGreaterThan(0);
    expect(view.getAllByText("Ownership").length).toBeGreaterThan(0);
    // The slug follows the title, and the address preview follows the slug.
    expect(field(CREATE_FIELD_IDS.slug).value).toBe("acme-status");
    expect(view.getByTestId("status-page-public-url").textContent).toContain(
      "/statuspage/view/acme-status",
    );
  });

  it("does not create while a blocker remains; Save names what to fix", async () => {
    const view = await renderCreate();
    fireEvent.click(
      await view.findByRole("button", { name: /create status page/i }),
    );
    // On the field itself, not only in the bar.
    expect(view.getAllByText(/^Enter a title/).length).toBeGreaterThan(1);
    expect(view.getAllByText(/^Enter an address/).length).toBeGreaterThan(1);
    expect(view.calls.some((call) => call.procedure === "createStatusPage")).toBe(
      false,
    );
  });

  it("creates the page and leaves for the builder", async () => {
    const view = await renderCreate();
    await typeTitle({ view, value: "Acme Status" });
    fireEvent.click(view.getByRole("button", { name: /create status page/i }));
    await waitFor(() => {
      const call = view.calls.find((c) => c.procedure === "createStatusPage");
      expect(call?.input).toEqual({ title: "Acme Status", slug: "acme-status" });
    });
    // The builder route is not mounted in this harness, so the editor unmounts.
    await waitFor(() => expect(view.queryByText("New status page")).toBeNull());
  });

  it("shows a server refusal without leaving the editor", async () => {
    const view = await renderCreate({
      createStatusPage: async () => {
        throw new Error("Address already in use");
      },
    });
    await typeTitle({ view, value: "Acme Status" });
    fireEvent.click(view.getByRole("button", { name: /create status page/i }));
    expect(await view.findByText(/Address already in use/)).toBeTruthy();
    expect(view.getByText("New status page")).toBeTruthy();
  });
});
