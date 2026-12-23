import React from "react";
import { z } from "zod";
import { defineFieldKind, testPluginMetadata } from "@checkstack/common";
import {
  FieldRendererSlot,
  createFrontendPlugin,
  createSlotExtension,
  defineFieldRenderer,
  type FieldRendererProps,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { ActionCard } from "../../src/components/ActionCard";
import { Button } from "../../src/components/Button";
import { Input } from "../../src/components/Input";
import { Label } from "../../src/components/Label";
import { TemplateValueInput } from "../../src/components/TemplateValueInput";
import {
  StepBadge,
  StepList,
  StepVariablesPanel,
  useStepList,
} from "../../src/components/step-editor";
import {
  createTemplateCompletionProvider,
  stepVariableCompletionFields,
  type StepVariableGroup,
} from "../../src/components/template-completion";

/**
 * A fake `demoSteps` field kind that proves the field-renderer hook end to
 * end: a collector config declares `field.custom(demoStepsKind, ...)`,
 * DynamicForm renders it through `FieldRendererSlot`, and falls back to the
 * JSON/YAML text editor when nothing is registered. The renderer is a small
 * step editor built from the shared step-editor pieces; a real editor (HTTP
 * steps, browser steps) follows the same shape.
 */
export const DemoStepSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string(),
  /** Name of a variable this step extracts, if any. */
  extract: z.string().optional(),
});
export type DemoStep = z.infer<typeof DemoStepSchema>;

export const demoStepsKind = defineFieldKind({
  plugin: { pluginId: "demo" },
  id: "steps",
  valueSchema: z.array(DemoStepSchema),
  fallback: "json",
});

/** A kind nobody registers a renderer for: always shows the text editor. */
export const demoUnrenderedKind = defineFieldKind({
  plugin: { pluginId: "demo" },
  id: "unrendered-steps",
  valueSchema: z.array(DemoStepSchema),
  fallback: "json",
});

/** The variables each step exposes to the ones after it. */
export function demoVariableGroups({
  steps,
}: {
  steps: readonly DemoStep[];
}): StepVariableGroup[] {
  return steps.map((step) => ({
    stepId: step.id,
    title: step.name,
    variables: [
      { name: "statusCode", type: "number" },
      ...(step.extract ? [{ name: step.extract, type: "string" }] : []),
    ],
  }));
}

export const DemoStepsField: React.FC<FieldRendererProps<DemoStep[]>> = ({
  id,
  value,
  onChange,
  issues,
  disabled,
}) => {
  const steps = value ?? [];
  const list = useStepList<DemoStep>({
    steps,
    onStepsChange: onChange,
    keyPrefix: "demo",
    noun: "Step",
    cloneStep: ({ step }) => ({ ...step, id: `${step.id}-copy`, name: `${step.name} copy` }),
    getLabel: ({ step }) => step.name,
  });
  return (
    <div className="space-y-3" data-testid={`${id}-demo-steps`}>
      <StepList
        list={list}
        disabled={disabled}
        emptyState={<p className="text-xs italic text-muted-foreground">No steps yet.</p>}
        renderStep={({ step, index, stepKey, dragHandleProps, reorder, onStepChange: set, onDelete, onDuplicate }) => {
          const earlier = demoVariableGroups({ steps: steps.slice(0, index) });
          const provider = createTemplateCompletionProvider({
            fields: () => stepVariableCompletionFields({ groups: earlier }),
            filters: [],
            mode: "template",
          });
          return (
            <ActionCard
              id={stepKey}
              title={step.name}
              category={`Step ${index + 1}`}
              icon="Globe"
              dragHandleProps={dragHandleProps}
              reorder={reorder}
              onDelete={onDelete}
              actions={onDuplicate ? [{ label: "Duplicate", icon: "Copy", onClick: onDuplicate }] : []}
              trailing={<StepBadge status="notRun" />}
              errors={issues
                .filter((issue) => issue.path[0] === index)
                .map((issue) => `${issue.path.slice(1).join(".") || "step"}: ${issue.message}`)}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={`${stepKey}-name`}>Name</Label>
                  <Input
                    id={`${stepKey}-name`}
                    value={step.name}
                    onChange={(event) => set({ ...step, name: event.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`${stepKey}-extract`}>Extract variable</Label>
                  <Input
                    id={`${stepKey}-extract`}
                    value={step.extract ?? ""}
                    onChange={(event) =>
                      set({ ...step, extract: event.target.value || undefined })
                    }
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor={`${stepKey}-url`}>URL</Label>
                  <TemplateValueInput
                    id={`${stepKey}-url`}
                    value={step.url}
                    onValueChange={(url) => set({ ...step, url })}
                    completionProvider={provider}
                    placeholder="https://example.com/${{ steps.login.statusCode }}"
                  />
                </div>
              </div>
            </ActionCard>
          );
        }}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={disabled}
        onClick={() =>
          list.append({
            id: `step-${steps.length + 1}`,
            name: `Step ${steps.length + 1}`,
            url: "https://",
          })
        }
      >
        Add step
      </Button>
      <StepVariablesPanel groups={demoVariableGroups({ steps })} />
    </div>
  );
};

let registered = false;

/** Register the demo renderer once (idempotent; a story or test calls it). */
export function registerDemoStepsRenderer(): void {
  if (registered) return;
  registered = true;
  hostPluginRegistry.register(
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "demo-steps" }),
      extensions: [
        createSlotExtension(FieldRendererSlot, {
          id: "field-renderer.demo-steps",
          ...defineFieldRenderer({ kind: demoStepsKind, component: DemoStepsField }),
        }),
      ],
    }),
  );
}
