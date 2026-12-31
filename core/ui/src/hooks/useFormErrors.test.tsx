import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { FormRow } from "../components/FormRow";
import { Input } from "../components/Input";
import { useFormErrors } from "./useFormErrors";

afterEach(cleanup);

function Subscribe({ onSubmit }: { onSubmit: () => void }) {
  const errors = useFormErrors();
  return (
    <form
      data-testid="form"
      {...errors.formProps({
        onSubmit: (event) => {
          event.preventDefault();
          onSubmit();
        },
      })}
    >
      <FormRow label="Name" htmlFor="name" required error={errors.errorOf("name")}>
        <Input id="name" required />
      </FormRow>
      <FormRow label="Email" htmlFor="email" required error={errors.errorOf("email")}>
        <Input id="email" type="email" required />
      </FormRow>
    </form>
  );
}

describe("useFormErrors", () => {
  it("says in our words what is missing, focuses the first field and does not submit", () => {
    const onSubmit = mock(() => {});
    const { getByTestId, getByText, queryByRole, getByLabelText } = render(<Subscribe onSubmit={onSubmit} />);
    expect(queryByRole("alert")).toBeNull();
    // The browser must stay silent: its bubble speaks the browser's language.
    expect((getByTestId("form") as HTMLFormElement).noValidate).toBe(true);
    fireEvent.submit(getByTestId("form"));
    expect(getByText("Enter a name.")).toBeTruthy();
    expect(getByText("Enter an email.")).toBeTruthy();
    expect(document.activeElement).toBe(getByLabelText(/^Name/));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("follows the typing after the first attempt, then submits", () => {
    const onSubmit = mock(() => {});
    const { getByTestId, getByText, queryByText, getByLabelText, queryByRole } = render(<Subscribe onSubmit={onSubmit} />);
    fireEvent.input(getByLabelText(/^Email/), { target: { value: "not a mail" } });
    expect(queryByRole("alert")).toBeNull();
    fireEvent.input(getByLabelText(/^Name/), { target: { value: "Ada" } });
    fireEvent.submit(getByTestId("form"));
    expect(queryByText("Enter a name.")).toBeNull();
    expect(getByText("Enter an email address, e.g. name@example.com.")).toBeTruthy();
    fireEvent.input(getByLabelText(/^Email/), { target: { value: "ada@example.com" } });
    expect(queryByRole("alert")).toBeNull();
    fireEvent.submit(getByTestId("form"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
