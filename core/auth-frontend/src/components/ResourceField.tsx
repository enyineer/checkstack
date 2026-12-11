import React from "react";
import { BUILTIN_FIELD_KINDS, type FieldKindValue } from "@checkstack/common";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import { ResourcePicker, SegmentedControl } from "@checkstack/ui";

import { resourceFieldMode, resourceHintOf, resourceNoun } from "./ResourceField.logic";
import { usePickResourcesSource } from "./ScopedResourcePicker";

/**
 * The renderer of every `field.resource(...)` field: a searchable picker over
 * the resources the signed-in user may use at the field's action, served by
 * `auth.pickResources` (caller-scoped, paged). In a templating form (the
 * automation editor) a single pick may also be a `{{ ... }}` template.
 */
type ResourceValue = FieldKindValue<typeof BUILTIN_FIELD_KINDS.resource>;

export const ResourceField: React.FC<FieldRendererProps<ResourceValue>> = ({
  id,
  value,
  onChange,
  invalid,
  errorId,
  disabled,
  schema,
  templating,
}) => {
  const hint = resourceHintOf(schema);
  const [chosenTemplate, setChosenTemplate] = React.useState<boolean | undefined>();

  const resourceType = hint?.type ?? "";
  const action = hint?.action ?? "read";
  const multiple = hint?.multiple === true;
  // The same caller-scoped source as every other entity picker.
  const { search, resolveSelected } = usePickResourcesSource({ resourceType, action });

  if (!hint) return null;

  const textValue = typeof value === "string" ? value : "";
  const mode = resourceFieldMode({
    templatable: templating !== undefined && !multiple,
    value: textValue,
    chosenTemplate,
  });

  const picker = (
    <ResourcePicker
      id={id}
      noun={resourceNoun(resourceType)}
      multiple={multiple}
      value={
        multiple
          ? (Array.isArray(value) ? value : [])
          : textValue
      }
      onChange={(next) => onChange(next)}
      search={search}
      resolveSelected={resolveSelected}
      disabled={disabled}
      invalid={invalid}
      aria-describedby={errorId}
    />
  );

  if (!templating || multiple) return picker;

  return (
    <div className="space-y-2">
      <SegmentedControl
        size="sm"
        ariaLabel="Value source"
        value={mode}
        onValueChange={(next) => setChosenTemplate(next === "template")}
        options={[
          { value: "pick", label: "Pick" },
          { value: "template", label: "Template" },
        ]}
      />
      {mode === "template"
        ? templating.renderTemplateInput({
            value: textValue,
            onChange: (next) => onChange(next === "" ? undefined : next),
          })
        : picker}
    </div>
  );
};

