import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, render } from "@checkstack/test-utils-frontend";
import { KeptMounted } from "./KeptMounted";
import { EditorSection } from "@checkstack/ui";
import { sectionAnchor } from "../editor/editor-sections.logic";

afterEach(() => cleanup());

/** Stands in for a plugin section: registers an unsaved part while mounted. */
function UnsavedPart({ id, parts }: { id: string; parts: Set<string> }) {
  const [value, setValue] = React.useState("");
  React.useEffect(() => {
    if (!value) return;
    parts.add(id);
    return () => {
      parts.delete(id);
    };
  }, [id, value, parts]);
  return (
    <button type="button" aria-label={`part ${id}`} data-value={value} onClick={() => setValue("changed")}>
      edit
    </button>
  );
}

/** The sheet: a placeholder that exists only while a system is open. */
function Harness({ parts }: { parts: Set<string> }) {
  const [open, setOpen] = React.useState<string>();
  const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen("s1")}>
        open s1
      </button>
      <button type="button" onClick={() => setOpen(undefined)}>
        done
      </button>
      {open && <div data-testid="sheet" ref={setTarget} />}
      <KeptMounted
        keys={["s1"]}
        activeKey={open}
        target={open ? target : null}
        render={(key) => <UnsavedPart id={`anomaly.exceptions:${key}`} parts={parts} />}
      />
    </>
  );
}

describe("plugin parts survive the editor's disclosure", () => {
  it("an unsaved per-system part survives the sheet's Done and shows again on reopen", () => {
    const parts = new Set<string>();
    const view = render(<Harness parts={parts} />);
    act(() => view.getByText("open s1").click());
    const input = view.getByLabelText("part anomaly.exceptions:s1");
    expect(view.getByTestId("sheet").contains(input)).toBe(true);
    act(() => input.click());
    expect(parts.has("anomaly.exceptions:s1")).toBe(true);

    act(() => view.getByText("done").click());
    expect(view.queryByTestId("sheet")).toBeNull();
    // Still mounted (hidden), still registered: Save will write it.
    expect(parts.has("anomaly.exceptions:s1")).toBe(true);

    act(() => view.getByText("open s1").click());
    const again = view.getByLabelText("part anomaly.exceptions:s1");
    expect(again.dataset.value).toBe("changed");
    expect(view.getByTestId("sheet").contains(again)).toBe(true);
  });

  it("a collapsed section keeps its plugin sections mounted (hidden)", () => {
    const parts = new Set<string>();
    function Page() {
      const [expanded, setExpanded] = React.useState(true);
      return (
        <EditorSection
          anchor={sectionAnchor("more")}
          title="More"
          collapsible
          expanded={expanded}
          onExpandedChange={setExpanded}
          issueCount={0}
          summary="More"
        >
          <UnsavedPart id="anomaly.defaults" parts={parts} />
        </EditorSection>
      );
    }
    const view = render(<Page />);
    const input = view.getByLabelText("part anomaly.defaults");
    act(() => input.click());
    expect(parts.has("anomaly.defaults")).toBe(true);
    act(() => view.getByRole("button", { name: /Collapse/ }).click());
    expect(parts.has("anomaly.defaults")).toBe(true);
    const kept = view.getByLabelText("part anomaly.defaults");
    expect(kept.dataset.value).toBe("changed");
    expect(kept.closest("[hidden]")).not.toBeNull();
  });
});
