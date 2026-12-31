import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { ActionConfig, FlowNode } from "@checkstack/voice-common";
import { ActionForm } from "./builtin-editors";
import { testNodeTypes } from "./test-support";

afterEach(cleanup);

const info = testNodeTypes().catalog.get({ type: "voice.action" });

function renderAction({ action }: { action: ActionConfig["action"] }) {
  if (!info)
    throw new Error("the action node type is missing from the catalog");
  const node = {
    id: "decide",
    type: "voice.action",
    action,
    confirm: { en: "Thank you." },
  } as FlowNode & ActionConfig;
  return render(
    <ActionForm
      node={node}
      onChange={() => {}}
      locale="en"
      idPrefix="n"
      info={info}
    />,
  );
}

describe("the outcome card editor", () => {
  it.each(["acknowledge", "escalate", "decline"] as const)(
    "edits only the confirmation of a %s card: no behavior setting",
    (action) => {
      const view = renderAction({ action });
      expect(view.getByLabelText(/Then says/)).toBeTruthy();
      expect(view.queryByRole("radio")).toBeNull();
      expect(view.queryByText(/escalate to the next (level|step)/i)).toBeNull();
    },
  );
});
