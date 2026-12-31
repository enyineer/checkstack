import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { FormRow } from "./FormRow";
import { Input } from "./Input";
import { Textarea } from "./Textarea";
import { NumberInput } from "./NumberInput";

afterEach(cleanup);

describe("FormRow", () => {
  it("labels an Input without an id (axe: label)", () => {
    const { getByLabelText } = render(
      <FormRow label="Title">
        <Input defaultValue="Latency" />
      </FormRow>,
    );
    expect((getByLabelText("Title") as HTMLInputElement).value).toBe("Latency");
  });

  it("labels a Textarea and a NumberInput the same way", () => {
    const { getByLabelText } = render(
      <>
        <FormRow label="Description">
          <Textarea defaultValue="text" />
        </FormRow>
        <FormRow label="Decimals">
          <NumberInput value={2} onValueChange={() => {}} />
        </FormRow>
      </>,
    );
    expect(getByLabelText("Description").tagName).toBe("TEXTAREA");
    expect(getByLabelText("Decimals").tagName).toBe("INPUT");
  });

  it("marks the text field of a row with an error, and only that one", () => {
    const { getByLabelText, getByPlaceholderText } = render(
      <>
        <FormRow label="Email" htmlFor="email" error="Enter an email.">
          <Input id="email" />
          <Input id="other" placeholder="second" />
        </FormRow>
        <FormRow label="Reason" error="Enter a reason.">
          <Textarea />
        </FormRow>
        <FormRow label="Fine">
          <Input />
        </FormRow>
      </>,
    );
    const invalid = (element: HTMLElement) => element.getAttribute("aria-invalid");
    expect(invalid(getByLabelText("Email"))).toBe("true");
    expect(invalid(getByLabelText("Reason"))).toBe("true");
    expect(invalid(getByPlaceholderText("second"))).toBeNull();
    expect(invalid(getByLabelText("Fine"))).toBeNull();
  });

  it("keeps an explicit htmlFor / id pair", () => {
    const { getByLabelText } = render(
      <FormRow label="Name" htmlFor="own-id">
        <Input id="own-id" />
      </FormRow>,
    );
    expect(getByLabelText("Name").id).toBe("own-id");
  });

  it("does not hand its id to an input outside the row", () => {
    const { container } = render(
      <>
        <FormRow label="Inside">
          <Input />
        </FormRow>
        <Input aria-label="Outside" />
      </>,
    );
    const inputs = container.querySelectorAll("input");
    expect(inputs[0]?.id).not.toBe("");
    expect(inputs[1]?.id).toBe("");
  });
});
