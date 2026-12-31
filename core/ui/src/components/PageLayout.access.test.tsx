import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { PageLayout } from "./PageLayout";

afterEach(() => cleanup());

const page = (access: { allowed: boolean; loading: boolean }) => (
  <MemoryRouter>
    <PageLayout
      title="Secrets"
      status="down"
      meta="Owned by Payments"
      createAction={<button type="button">New secret</button>}
      actions={<button type="button">Follow</button>}
      {...access}
    >
      <p>content</p>
    </PageLayout>
  </MemoryRouter>
);

describe("PageLayout access", () => {
  it("shows Access denied for a verdict that is known, never an endless spinner", () => {
    const view = render(page({ allowed: false, loading: false }));
    expect(view.getByText("Access denied")).toBeTruthy();
    expect(view.container.querySelector("h1")?.textContent).toBe("Secrets");
    expect(view.queryByText("content")).toBeNull();
  });

  it("keeps facts and actions of a closed page to itself", () => {
    const view = render(page({ allowed: false, loading: false }));
    expect(view.queryByText("Owned by Payments")).toBeNull();
    expect(view.queryByText("New secret")).toBeNull();
    expect(view.queryByText("Follow")).toBeNull();
  });

  it("waits while the verdict is loading", () => {
    const view = render(page({ allowed: false, loading: true }));
    expect(view.queryByText("Access denied")).toBeNull();
    expect(view.queryByText("content")).toBeNull();
  });

  it("requires `loading` together with `allowed` in its types", () => {
    // @ts-expect-error -- a verdict without its loading state is ambiguous.
    const element = <PageLayout title="Secrets" allowed={false}>x</PageLayout>;
    expect(element).toBeTruthy();
  });
});
