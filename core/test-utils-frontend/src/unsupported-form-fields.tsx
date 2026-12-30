import { DynamicForm, type DynamicFormProps } from "@checkstack/ui";
import { render } from "@testing-library/react";

/**
 * Paths of the settings the form of a config schema (`toJsonSchema`) has no
 * input for.
 */
export function unsupportedFormFields({
  schema,
}: {
  schema: Record<string, unknown>;
}): string[] {
  const { container, unmount } = render(
    <DynamicForm
      schema={schema as DynamicFormProps["schema"]}
      value={{}}
      onValueChange={() => {}}
      onDefaultsFilled={() => {}}
    />,
  );
  const paths = [...container.querySelectorAll("[data-unsupported-field]")].map(
    (field) => field.getAttribute("data-unsupported-field") ?? "",
  );
  unmount();
  return paths;
}
