import React from "react";
import { selectPlaceholder } from "./DynamicForm/utils";
import type { DynamicFormProps } from "./DynamicForm";
import {
  FormRow,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  DynamicForm,
} from "..";
import { JsonSchema } from "./DynamicForm";

export interface PluginOption {
  id: string;
  label: string;
  description?: string;
  configSchema: JsonSchema;
}

interface PluginConfigFormProps {
  label: string;
  plugins: PluginOption[];
  selectedPluginId: string;
  onPluginChange: (id: string) => void;
  config: Record<string, unknown>;
  onConfigChange: (config: Record<string, unknown>) => void;
  /** Defaults the form fills in: apply them to the draft and its baseline (see `DynamicForm`). */
  onDefaultsFilled: DynamicFormProps["onDefaultsFilled"];
  onValidChange?: (isValid: boolean) => void;
  /** Secrets that hold a stored value (dotted paths), shown as "stored". */
  storedSecretFields?: string[];
  disabled?: boolean;
}

export const PluginConfigForm: React.FC<PluginConfigFormProps> = ({
  label,
  plugins,
  selectedPluginId,
  onPluginChange,
  config,
  onConfigChange,
  onDefaultsFilled,
  onValidChange,
  storedSecretFields,
  disabled,
}) => {
  const selectedPlugin = plugins.find((p) => p.id === selectedPluginId);

  return (
    <div className="space-y-6">
      <FormRow label={label} htmlFor="plugin-select">
        <Select
          value={selectedPluginId}
          onValueChange={onPluginChange}
          disabled={disabled}
        >
          <SelectTrigger id="plugin-select">
            <SelectValue placeholder={selectPlaceholder(label)} />
          </SelectTrigger>
          <SelectContent>
            {plugins.map((plugin) => (
              <SelectItem key={plugin.id} value={plugin.id} description={plugin.description}>
                {plugin.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormRow>

      {selectedPlugin && Object.keys(selectedPlugin.configSchema.properties ?? {}).length > 0 && (
        <div className="space-y-4">
          <div className="pt-4 border-t border-border">
            <h3 className="text-lg font-semibold">Configuration</h3>
            <p className="text-sm text-muted-foreground">
              Configure the settings for {selectedPlugin.label}
            </p>
          </div>

          <DynamicForm
            schema={selectedPlugin.configSchema}
            value={config}
            onValueChange={onConfigChange}
            onDefaultsFilled={onDefaultsFilled}
            onValidChange={onValidChange}
            keepExistingSecretFields={storedSecretFields}
          />
        </div>
      )}
    </div>
  );
};
