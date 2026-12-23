import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { NotFound, PageNotFound } from "./NotFound";

afterEach(() => cleanup());

describe("NotFound", () => {
  it("says what is missing and leads back to its list", () => {
    const { container, getByRole, getByText } = render(
      <MemoryRouter>
        <NotFound
          subject="system"
          backTo={{ label: "systems", to: "/systems" }}
        />
      </MemoryRouter>,
    );
    const titles = container.querySelectorAll("h1");
    expect(titles).toHaveLength(1);
    expect(titles[0]?.textContent).toBe("System not found");
    expect(getByText("This system does not exist or was deleted.")).toBeTruthy();
    expect(
      getByRole("link", { name: "Back to systems" }).getAttribute("href"),
    ).toBe("/systems");
  });

  it("does not tell a missing object from one the person may not see", () => {
    const { getByText } = render(
      <MemoryRouter>
        <NotFound
          subject="incident"
          backTo={{ label: "incidents", to: "/incidents" }}
        />
      </MemoryRouter>,
    );
    expect(
      getByText("You also see this page if you do not have access to it."),
    ).toBeTruthy();
  });

  it("requires a way back in its types", () => {
    // @ts-expect-error -- `backTo` is required: no dead ends.
    const element = <NotFound subject="system" />;
    expect(element).toBeTruthy();
  });
});

describe("PageNotFound", () => {
  it("says it plainly and offers Home", () => {
    const { getByRole, getByText } = render(
      <MemoryRouter>
        <PageNotFound />
      </MemoryRouter>,
    );
    expect(getByRole("heading", { level: 1 }).textContent).toBe("Page not found");
    expect(getByText("This page does not exist or was moved.")).toBeTruthy();
    expect(getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
  });
});
