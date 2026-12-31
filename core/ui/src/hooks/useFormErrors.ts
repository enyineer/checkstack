import * as React from "react";
import {
  emptyFieldMessage,
  formatMessage,
  lengthMessage,
} from "../components/DynamicForm/fieldMessages.logic";

type FieldElement = HTMLInputElement | HTMLTextAreaElement;

const isFieldElement = (element: Element): element is FieldElement =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;

/** What the field is called: its label without the star and "Optional". */
function nameOf({ element }: { element: FieldElement }): string {
  const [label] = element.labels ?? [];
  const own = label
    ? [...label.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join("")
        .trim()
    : "";
  return own || element.getAttribute("aria-label") || "value";
}

/** What is wrong with one field, in our words; `undefined` when it is fine. */
export function fieldElementProblem({ element }: { element: FieldElement }): string | undefined {
  if (element.disabled) return undefined;
  const { value, type } = element;
  if (value.trim() === "") {
    return element.required ? emptyFieldMessage({ label: nameOf({ element }), propSchema: undefined }) : undefined;
  }
  // The browser's checks for these two are the rule; only its words are not ours.
  if (type === "email" && !/^[^\s@]+@[^\s@]+$/.test(value.trim())) return formatMessage({ format: "email" });
  if (type === "url" && !URL.canParse(value.trim())) return formatMessage({ format: "url" });
  if (element.minLength > 0 && value.length < element.minLength) {
    return lengthMessage({ limit: element.minLength, direction: "min" });
  }
  return undefined;
}

export interface FormErrors {
  /** Spread on the `<form>`: turns the browser's own messages off and checks before `onSubmit`. */
  formProps: (input: { onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) => {
    noValidate: true;
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
    onInput: (event: React.FormEvent<HTMLFormElement>) => void;
  };
  /** The message for the field with this id, for a `FormError` or a `FormRow`. */
  errorOf: (id: string) => string | undefined;
}

/**
 * The one way a hand-written form reports a missing or malformed field: our
 * red text under the input, in our words, instead of the browser's bubble in
 * the browser's language. The rules stay on the inputs (`required`,
 * `type="email"`, `minLength`). Nothing is red before the first attempt; from
 * then on the messages follow the typing, and the first bad field gets the
 * focus. Generated forms do this themselves; a form with rules of its own adds
 * them in `onSubmit`.
 *
 * ```tsx
 * const errors = useFormErrors();
 * <form {...errors.formProps({ onSubmit: () => toast.success("Saved") })}>
 *   <FormRow label="Email" htmlFor="email" required error={errors.errorOf("email")}>
 *     <Input id="email" type="email" required />
 *   </FormRow>
 * </form>
 * ```
 */
export function useFormErrors(): FormErrors {
  const [errors, setErrors] = React.useState<ReadonlyMap<string, string>>(new Map());
  const attempted = React.useRef(false);

  const check = (form: HTMLFormElement): FieldElement | undefined => {
    const next = new Map<string, string>();
    let first: FieldElement | undefined;
    for (const element of form.elements) {
      if (!isFieldElement(element) || element.id === "") continue;
      const problem = fieldElementProblem({ element });
      if (problem === undefined) continue;
      next.set(element.id, problem);
      first ??= element;
    }
    setErrors(next);
    return first;
  };

  return {
    formProps: ({ onSubmit }) => ({
      noValidate: true,
      onSubmit: (event) => {
        attempted.current = true;
        const first = check(event.currentTarget);
        if (first) {
          event.preventDefault();
          first.focus();
          return;
        }
        onSubmit(event);
      },
      onInput: (event) => {
        if (attempted.current) check(event.currentTarget);
      },
    }),
    errorOf: (id) => errors.get(id),
  };
}
