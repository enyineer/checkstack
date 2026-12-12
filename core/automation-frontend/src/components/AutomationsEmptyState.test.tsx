import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import {
  getPendingAssistantRequest,
  clearAssistantRequest,
} from "@checkstack/ai-frontend";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AutomationsEmptyState } from "./AutomationsEmptyState";

const renderIt = (props: { systemFilter: boolean; canCreate: boolean }) =>
  render(
    <MemoryRouter>
      <AutomationsEmptyState {...props} />
    </MemoryRouter>,
  );

describe("AutomationsEmptyState", () => {
  it("offers template, assistant and blank starts to a creator", () => {
    const { getByRole } = renderIt({ systemFilter: false, canCreate: true });
    expect(
      getByRole("link", { name: /Start from a template/ }).getAttribute("href"),
    ).toBe("/automations/templates");
    expect(getByRole("button", { name: /Describe it to the assistant/ })).toBeTruthy();
    expect(getByRole("link", { name: /Start blank/ })).toBeTruthy();
  });

  it("opens the assistant pre-filled with the example prompt", () => {
    const { getByRole } = renderIt({ systemFilter: false, canCreate: true });
    fireEvent.click(getByRole("button", { name: /Describe it to the assistant/ }));
    const pending = getPendingAssistantRequest();
    expect(pending?.text).toContain("critical incident");
    if (pending) clearAssistantRequest({ id: pending.id });
  });

  it("shows no create actions to a viewer", () => {
    const { queryByRole, getByText } = renderIt({
      systemFilter: false,
      canCreate: false,
    });
    expect(queryByRole("link")).toBeNull();
    expect(getByText(/an admin creates an automation/)).toBeTruthy();
  });

  it("explains the system-filtered case", () => {
    const { getByText, queryByRole } = renderIt({
      systemFilter: true,
      canCreate: true,
    });
    expect(getByText("No automations ran for this system")).toBeTruthy();
    expect(queryByRole("link")).toBeNull();
  });
});
