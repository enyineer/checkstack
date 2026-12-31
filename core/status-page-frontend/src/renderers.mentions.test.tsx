import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render, within } from "@testing-library/react";
import { BUILTIN_WIDGET_IDS } from "@checkstack/status-page-common";
import { BlockRenderer, useStatusWidgetRenderers } from "./renderers";

/**
 * Mention resolution on a PUBLIC page reaches a renderer as the
 * `resolveMention` PROP (a renderer from a plugin's public remote cannot read
 * this bundle's contexts), handed over by `BlockRenderer`.
 *
 * These cover the Text content block, the one authored-markdown widget
 * status-page itself renders. The event feeds' update messages are covered
 * with their renderers in the incident / maintenance plugins.
 */

const MENTION = "[Database upgrade](checkstack:maintenance/abc-123)";

/** Renders one block through the real renderer registry, inside the context. */
function renderBlock({
  type,
  data,
  resolveMention,
}: {
  type: string;
  data: unknown;
  resolveMention: ((ref: { type: string; id: string }) => string | undefined) | null;
}) {
  const Harness = () => {
    const renderers = useStatusWidgetRenderers();
    return (
      <BlockRenderer
        block={{ id: "b1", type, data }}
        renderers={renderers}
        resolveMention={resolveMention}
      />
    );
  };
  // Scoped to THIS render's container: RTL's destructured queries bind to
  // document.body, so repeated accessible names across tests in one file
  // collide as "found multiple elements" whenever cleanup does not run between
  // them - a property of the runner, not of the component.
  const result = render(<Harness />);
  return { ...result, q: within(result.container) };
}

describe("Text block resolves mentions through the prop", () => {
  it("renders a resolved mention as a link", () => {
    const { q } = renderBlock({
      type: BUILTIN_WIDGET_IDS.text,
      data: { markdown: `See ${MENTION} for details.` },
      resolveMention: () => "/view/acme/maintenance/abc-123",
    });

    expect(
      q.getByRole("link", { name: "Database upgrade" }).getAttribute("href"),
    ).toBe("/view/acme/maintenance/abc-123");
  });

  it("renders an UNRESOLVED mention as plain text", () => {
    // The confidentiality direction: a reference this page does not publish
    // must not become a link, because a dead link still confirms it exists.
    const { q } = renderBlock({
      type: BUILTIN_WIDGET_IDS.text,
      data: { markdown: `See ${MENTION} for details.` },
      resolveMention: () => undefined,
    });

    expect(q.getByText(/Database upgrade/)).toBeTruthy();
    expect(q.queryByRole("link")).toBeNull();
  });

  it("renders plain text when no resolver is provided at all", () => {
    // The builder preview provides none.
    const { q } = renderBlock({
      type: BUILTIN_WIDGET_IDS.text,
      data: { markdown: MENTION },
      resolveMention: null,
    });

    expect(q.queryByRole("link")).toBeNull();
  });
});
