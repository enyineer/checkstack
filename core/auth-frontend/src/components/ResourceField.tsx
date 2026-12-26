import React from "react";
import {
  BUILTIN_FIELD_KINDS,
  foreignResourceType,
  type FieldKindValue,
} from "@checkstack/common";
import type { FieldRendererProps } from "@checkstack/frontend-api";
import { SegmentedControl } from "@checkstack/ui";

import { resourceFieldMode, resourceHintOf, withinParentIdsOf } from "./ResourceField.logic";
import { ScopedResourcePicker } from "./ScopedResourcePicker";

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
  formValues,
}) => {
  const hint = resourceHintOf(schema);
  const [chosenTemplate, setChosenTemplate] = React.useState<boolean | undefined>();

  if (!hint) return null;

  const multiple = hint.multiple === true;
  const textValue = typeof value === "string" ? value : "";
  const mode = resourceFieldMode({
    templatable: templating !== undefined && !multiple,
    value: textValue,
    chosenTemplate,
  });

  const shared = {
    id,
    resourceType: foreignResourceType({ qualified: hint.type }),
    action: hint.action,
    disabled,
    invalid,
    ariaDescribedBy: errorId,
    withinParentIds: withinParentIdsOf({ hint, formValues }),
  };
  const picker = multiple ? (
    <ScopedResourcePicker
      {...shared}
      mode="multiple"
      value={Array.isArray(value) ? value : []}
      onValueChange={(next) => onChange(next)}
    />
  ) : (
    <ScopedResourcePicker
      {...shared}
      value={textValue === "" ? null : textValue}
      // An unset field is absent from the config, never stored as `null`.
      onValueChange={(next) => onChange(next ?? undefined)}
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

