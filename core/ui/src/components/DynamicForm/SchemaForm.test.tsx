import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { z } from "zod";
import { defineForm, field } from "@checkstack/common";

import { SchemaForm } from "./SchemaForm";

const form = defineForm(
  z.object({
    name: field.text({ label: "Name", section: "basics" }),
    url: field.text({ label: "URL", format: "url", section: "basics" }),
    retries: field
      .number({ label: "Retries", min: 0, max: 5, integer: true, section: "basics", advanced: true })
      .default(1),
  }),
  {
    sections: [{ id: "basics", title: "Basics" }],
    summary: (value) => `Checks ${value.url}`,
  },
);

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

function Harness({
  initial,
  onSubmit,
}: {
  initial: Record<string, unknown>;
  onSubmit: (value: z.output<typeof form.schema>) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <SchemaForm
      form={form}
      value={value}
      onValueChange={setValue}
      initialValue={initial}
      onDiscard={() => setValue(initial)}
      onSubmit={onSubmit}
    />
  );
}

describe("SchemaForm", () => {
  afterEach(() => cleanup());

  it("shows nothing before submit, then a summary and inline errors", async () => {
    const submitted: unknown[] = [];
    const utils = render(<Harness initial={{}} onSubmit={(value) => submitted.push(value)} />);
    expect(utils.queryByRole("alert")).toBeNull();
    expect(utils.getByText("Basics")).toBeTruthy();

    fireEvent.click(utils.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(utils.getByText("Fix 2 problems to save")).toBeTruthy());
    expect(utils.getByText("Enter a name.")).toBeTruthy();
    expect(utils.getByText("Enter a name")).toBeTruthy();
    expect(submitted).toEqual([]);
  });

  it("shows a format error when the field is left, before any submit", async () => {
    const utils = render(<Harness initial={{ name: "Shop" }} onSubmit={() => {}} />);
    const url = utils.container.querySelector("#field-url") as HTMLElement;
    typeInto(url, "not a url");
    expect(utils.queryByText("Enter a full URL, e.g. https://example.com.")).toBeNull();
    act(() => {
      fireEvent.blur(url);
    });
    await waitFor(() =>
      expect(utils.getByText("Enter a full URL, e.g. https://example.com.")).toBeTruthy(),
    );
    // The required error of the untouched name field still waits for submit.
    expect(utils.queryByText("Enter a name.")).toBeNull();
  });

  it("submits the parsed value, marks changes and offers discard", async () => {
    const submitted: unknown[] = [];
    const utils = render(
      <Harness initial={{ name: "Shop", url: "https://shop.example" }} onSubmit={(value) => submitted.push(value)} />,
    );
    expect(utils.queryByText("Unsaved changes")).toBeNull();
    typeInto(utils.container.querySelector("#field-name") as HTMLElement, "Shop 2");
    await waitFor(() => expect(utils.getByText("Unsaved changes")).toBeTruthy());
    expect(utils.getByText("Checks https://shop.example")).toBeTruthy();

    fireEvent.click(utils.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]).toEqual({ name: "Shop 2", url: "https://shop.example", retries: 1 });

    fireEvent.click(utils.getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(utils.queryByText("Unsaved changes")).toBeNull());
  });

  it("never reports the defaults it shows: opening a form changes nothing", () => {
    const changes: unknown[] = [];
    const utils = render(
      <SchemaForm form={form} value={{ name: "Shop" }} onValueChange={(next) => changes.push(next)} onSubmit={() => {}} />,
    );
    expect(changes).toEqual([]);
    expect(utils.queryByText("Unsaved changes")).toBeNull();
  });

  it("keeps Save off with requireChanges until something changed", () => {
    const utils = render(
      <SchemaForm
        form={form}
        value={{ name: "Shop", url: "https://shop.example" }}
        onValueChange={() => {}}
        onSubmit={() => {}}
        requireChanges
      />,
    );
    expect((utils.getByRole("button", { name: "No changes" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens More options on an error inside and names changed values while closed", async () => {
    const utils = render(
      <Harness initial={{ name: "Shop", url: "https://shop.example", retries: 3 }} onSubmit={() => {}} />,
    );
    const toggle = utils.getByRole("button", { name: /More options/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(utils.getByText("Changed: Retries")).toBeTruthy();

    fireEvent.click(toggle);
    typeInto(utils.container.querySelector("#field-retries") as HTMLElement, "9");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(utils.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
    expect(utils.getByText("Enter a number from 0 to 5.")).toBeTruthy();
  });

  it("lets the user fold More options even while a field inside has an error, and says so", async () => {
    const utils = render(
      <Harness initial={{ name: "Shop", url: "https://shop.example", retries: 3 }} onSubmit={() => {}} />,
    );
    const toggle = utils.getByRole("button", { name: /More options/ });
    fireEvent.click(toggle);
    typeInto(utils.container.querySelector("#field-retries") as HTMLElement, "9");
    fireEvent.click(utils.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
    // The toggle is not dead: it folds, and the hidden error is named.
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(utils.getByText("Has errors")).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("sets formId as the form id so an outside submit button submits it", async () => {
    const submitted: unknown[] = [];
    function External() {
      const [value, setValue] = useState<Record<string, unknown>>({
        name: "Shop",
        url: "https://shop.example",
      });
      return (
        <>
          <SchemaForm
            form={form}
            value={value}
            onValueChange={setValue}
            onSubmit={(parsed) => {
              submitted.push(parsed);
            }}
            saveBar="none"
            formId="external-form"
          />
          <button type="submit" form="external-form">
            Create
          </button>
        </>
      );
    }
    const utils = render(<External />);
    expect(utils.container.querySelector("form")?.id).toBe("external-form");
    expect(utils.queryByRole("button", { name: "Save changes" })).toBeNull();

    fireEvent.click(utils.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(submitted[0]).toEqual({ name: "Shop", url: "https://shop.example", retries: 1 });
  });

  it("runs validation when the outside button submits an invalid form", async () => {
    const submitted: unknown[] = [];
    const utils = render(
      <>
        <SchemaForm
          form={form}
          value={{}}
          onValueChange={() => {}}
          onSubmit={(parsed) => {
            submitted.push(parsed);
          }}
          saveBar="none"
          formId="external-invalid"
        />
        <button type="submit" form="external-invalid">
          Create
        </button>
      </>,
    );
    fireEvent.click(utils.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(utils.getByText("Fix 2 problems to save")).toBeTruthy());
    expect(submitted).toEqual([]);
  });

  it("renders no form id without formId", () => {
    const utils = render(<Harness initial={{}} onSubmit={() => {}} />);
    expect(utils.container.querySelector("form")?.hasAttribute("id")).toBe(false);
  });
});
