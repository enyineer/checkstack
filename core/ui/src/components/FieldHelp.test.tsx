import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import { FieldHelp, LabelWithHelp } from "./FieldHelp";

const help = {
  summary: "Runs the automation as this account.",
  details: "Actions are authorized as the account.",
  example: "automation-bot",
  docsPath: docsPath({ slug: APP_DOC_SLUGS.teamsAndAccess }),
};

describe("FieldHelp", () => {
  it("renders nothing without help", () => {
    const { container } = render(<FieldHelp help={undefined} subject="X" />);
    expect(container.querySelector("button")).toBeNull();
  });

  it("is a named button, closed by default", () => {
    const { getByRole, queryByText } = render(
      <FieldHelp help={help} subject="Run as" />,
    );
    const button = getByRole("button", { name: "Help: Run as" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(queryByText(help.summary)).toBeNull();
  });

  it("opens on click with summary, details, example and docs link", () => {
    const { getByRole, getByText } = render(
      <FieldHelp help={help} subject="Run as" />,
    );
    fireEvent.click(getByRole("button", { name: "Help: Run as" }));
    expect(getByText(help.summary)).toBeTruthy();
    expect(getByText(help.details)).toBeTruthy();
    expect(getByText("automation-bot")).toBeTruthy();
    const link = getByRole("link", { name: /Learn more/ });
    expect(link.getAttribute("href")).toBe(help.docsPath);
    expect(link.getAttribute("href")).toBe("/checkstack/user-guide/concepts/teams-and-access/");
    expect(link.getAttribute("rel")).toContain("noreferrer");
  });

  it("omits optional sections when absent", () => {
    const { getByRole, queryByText, queryByRole } = render(
      <FieldHelp help={{ summary: "Only this." }} subject="F" />,
    );
    fireEvent.click(getByRole("button", { name: "Help: F" }));
    expect(queryByText("Example")).toBeNull();
    expect(queryByRole("link")).toBeNull();
  });

  it("opens from the keyboard (Enter) and closes on Escape", () => {
    const { getByRole, queryByText } = render(
      <FieldHelp help={help} subject="Run as" />,
    );
    const button = getByRole("button", { name: "Help: Run as" });
    button.focus();
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.click(button);
    expect(queryByText(help.summary)).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? button, { key: "Escape" });
    expect(queryByText(help.summary)).toBeNull();
  });
});

describe("LabelWithHelp", () => {
  it("renders the label and a help button named after it", () => {
    const { container } = render(
      <LabelWithHelp htmlFor="x" help={help}>
        Run as
      </LabelWithHelp>,
    );
    const scope = within(container);
    expect(scope.getByText("Run as").tagName).toBe("LABEL");
    expect(scope.getByRole("button", { name: "Help: Run as" })).toBeTruthy();
  });
});
