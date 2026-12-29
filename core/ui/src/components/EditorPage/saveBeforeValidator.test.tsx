import "@checkstack/test-dom-setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import React from "react";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SchemaFormSections, useSchemaFormSections } from "../ConnectorSetup/SchemaFormSections";
import { DynamicForm } from "../DynamicForm/DynamicForm";
import type { FieldProblem } from "../DynamicForm/schemaValidation.logic";
import { loadAjv, resetAjvForTest } from "../DynamicForm/ajv-loader";
import type { JsonSchema } from "../DynamicForm/types";
import { EditorBody, EditorSaveBar, useEditorSections, useSaveShortcut } from "./EditorPage";

const schema: JsonSchema = {
  type: "object",
  properties: { target: { type: "string", title: "Target", minLength: 1 } },
  required: ["target"],
};

/** A schema editor as the pages build it: save checks the problems it knows. */
function Editor({ onSaved, onSaveRun }: { onSaved: () => void; onSaveRun: () => void }) {
  const [value, setValue] = React.useState<Record<string, unknown>>({ target: "" });
  const { sectionDefs, issues } = useSchemaFormSections({ schema, value, idPrefix: "t" });
  const editor = useEditorSections({ prefix: "ed", sections: sectionDefs, issues });
  const save = () => {
    onSaveRun();
    if (issues.length === 0) onSaved();
  };
  useSaveShortcut({ onSave: save, pending: false });
  return (
    <EditorBody index={editor.indexProps}>
      <SchemaFormSections
        schema={schema}
        value={value}
        onValueChange={setValue}
        onDefaultsFilled={setValue}
        idPrefix="t"
        sectionProps={editor.sectionProps}
      />
      <EditorSaveBar
        mode="create"
        createLabel="Create thing"
        issues={issues}
        dirty
        pending={false}
        onSave={save}
        onJump={editor.jumpTo}
      />
    </EditorBody>
  );
}

/** An editor whose form reports its problems to the page, like the health check editor. */
function ReportingEditor({ onSaved, formLoaded }: { onSaved: () => void; formLoaded: boolean }) {
  // Its own schema: a compiled one is cached and would need no validator.
  const [ownSchema] = React.useState(() => structuredClone(schema));
  const [value, setValue] = React.useState<Record<string, unknown>>({ target: "" });
  const [problems, setProblems] = React.useState<readonly FieldProblem[]>([]);
  const issues = problems.map((problem) => ({ section: "a", anchor: "r-target", message: problem.message }));
  const editor = useEditorSections({ prefix: "ed", sections: [{ id: "a", title: "A" }], issues });
  return (
    <EditorBody index={editor.indexProps}>
      {formLoaded && (
        <DynamicForm
          schema={ownSchema}
          value={value}
          onValueChange={setValue}
          onDefaultsFilled={setValue}
          onProblemsChange={setProblems}
          idPrefix="r"
        />
      )}
      <EditorSaveBar
        mode="create"
        createLabel="Create thing"
        issues={issues}
        dirty
        pending={false}
        settling={!formLoaded}
        onSave={() => {
          if (issues.length === 0) onSaved();
        }}
        onJump={editor.jumpTo}
      />
    </EditorBody>
  );
}

// jsdom cannot scroll.
Element.prototype.scrollIntoView ??= () => {};

describe("Save pressed before the form's validator has loaded", () => {
  beforeEach(() => resetAjvForTest());
  afterEach(async () => {
    cleanup();
    await loadAjv();
  });

  for (const how of ["the button", "Ctrl+S"] as const) {
    it(`waits, then shows the problems and leads to the first one (${how})`, async () => {
      let saved = 0;
      let runs = 0;
      const view = render(<Editor onSaved={() => saved++} onSaveRun={() => runs++} />);
      if (how === "the button") fireEvent.click(view.getByRole("button", { name: "Create thing" }));
      else fireEvent.keyDown(document.body, { key: "s", ctrlKey: true });
      expect(runs).toBe(0);
      await view.findByText("Fix before saving:");
      await waitFor(() => expect(document.activeElement?.id).toBe("t-target"));
      expect(runs).toBe(1);
      expect(saved).toBe(0);
    });
  }

  for (const validator of ["not loaded", "loaded"] as const) {
    it(`waits for a form that is still loading and for what it reports (validator ${validator})`, async () => {
      if (validator === "loaded") await loadAjv();
      let saved = 0;
      const editor = (formLoaded: boolean) => (
        <ReportingEditor onSaved={() => saved++} formLoaded={formLoaded} />
      );
      const view = render(editor(false));
      fireEvent.click(view.getByRole("button", { name: "Create thing" }));
      expect(view.queryByText("Fix before saving:")).toBeNull();
      view.rerender(editor(true));
      await view.findByText("Fix before saving:");
      await waitFor(() => expect(document.activeElement?.id).toBe("r-target"));
      expect(saved).toBe(0);
    });
  }
});
