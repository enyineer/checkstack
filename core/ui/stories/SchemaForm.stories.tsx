import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { z } from "zod";
import { defineForm, field } from "@checkstack/common";

import { Button } from "../src/components/Button";
import { FormHostProvider, SchemaForm } from "../src/components/DynamicForm";

const meta: Meta = {
  title: "Components/Forms/SchemaForm",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

const httpCheckForm = defineForm(
  z.object({
    url: field.text({
      label: "URL",
      format: "url",
      section: "target",
      placeholder: "https://example.com/health",
      help: { summary: "The address the check requests." },
    }),
    method: field
      .enum(["GET", "HEAD", "POST"], {
        label: "Method",
        section: "target",
        style: "segmented",
        labels: { GET: "GET", HEAD: "HEAD", POST: "POST" },
      })
      .default("GET"),
    intervalSeconds: field
      .duration({ storedAs: "s", label: "Check every", section: "timing", presets: ["30s", "1m", "5m"], min: "10s" })
      .default(60),
    timeoutMs: field
      .duration({ storedAs: "ms", label: "Timeout", section: "timing", advanced: true, presets: ["5s", "10s", "30s"], max: "1m" })
      .default(10_000),
    headers: field.keyValue({ label: "Headers", section: "timing", advanced: true, keyLabel: "Header", valueLabel: "Value" }).optional(),
    token: field.secret({ label: "Bearer token", section: "auth" }).optional(),
  }),
  {
    sections: [
      { id: "target", title: "What to check" },
      { id: "timing", title: "Timing", description: "How often and how long to wait." },
      { id: "auth", title: "Authentication" },
    ],
    summary: (value) => `Checks ${value.url} every ${value.intervalSeconds} seconds`,
  },
);

const Demo = ({ initial }: { initial: Record<string, unknown> }) => {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState<unknown>();
  return (
    <div className="max-w-2xl space-y-4">
      <SchemaForm
        form={httpCheckForm}
        value={value}
        onValueChange={setValue}
        initialValue={initial}
        onDiscard={() => setValue(initial)}
        onSubmit={(parsed) => setSaved(parsed)}
      />
      {saved !== undefined && (
        <pre className="rounded-md border bg-card p-3 text-xs">{JSON.stringify(saved, undefined, 2)}</pre>
      )}
    </div>
  );
};

/** Press Save on the empty form to see the error summary and inline errors. */
export const Empty: Story = { render: () => <Demo initial={{}} /> };

/** An existing check: "More options" names the changed timeout while closed. */
export const Editing: Story = {
  render: () => (
    <Demo initial={{ url: "https://shop.example/health", method: "HEAD", intervalSeconds: 300, timeoutMs: 30_000 }} />
  ),
};

/**
 * A dialog-style footer outside the form: `saveBar="none"` plus `formId`, and
 * the footer button submits with `type="submit" form={formId}`. Enter in a
 * single-line field submits too.
 */
export const ExternalSubmit: Story = {
  render: function Render() {
    const [value, setValue] = useState<Record<string, unknown>>({});
    const [saved, setSaved] = useState<unknown>();
    return (
      <div className="max-w-2xl space-y-4 rounded-md border bg-card p-4">
        <SchemaForm
          form={httpCheckForm}
          value={value}
          onValueChange={setValue}
          onSubmit={(parsed) => setSaved(parsed)}
          saveBar="none"
          formId="story-external-submit"
        />
        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button type="submit" form="story-external-submit">
            Create check
          </Button>
        </div>
        {saved !== undefined && (
          <pre className="rounded-md border bg-card p-3 text-xs">{JSON.stringify(saved, undefined, 2)}</pre>
        )}
      </div>
    );
  },
};

const webhookForm = defineForm(
  z.object({
    url: field.text({ label: "Webhook URL", format: "url" }),
    signingKey: field.secret({
      label: "Signing key",
      allowReference: true,
      help: { summary: "Pick a stored secret or type a new value." },
    }),
  }),
);

/**
 * `FormHostProvider` supplies page values to every form below it: here the
 * stored secret names a secret field can reference.
 */
export const WithHostValues: Story = {
  render: function Render() {
    const [value, setValue] = useState<Record<string, unknown>>({});
    return (
      <FormHostProvider value={HOST}>
        <div className="max-w-2xl">
          <SchemaForm form={webhookForm} value={value} onValueChange={setValue} onSubmit={() => {}} saveBar="static" />
        </div>
      </FormHostProvider>
    );
  },
};

const HOST = { secretNames: ["WEBHOOK_SIGNING_KEY", "SLACK_TOKEN"] };

const CardDemo = () => {
  const [value, setValue] = useState<Record<string, unknown>>({ url: "https://example.com" });
  return (
    <div className="max-w-2xl">
      <SchemaForm form={httpCheckForm} value={value} onValueChange={setValue} onSubmit={() => {}} saveBar="static" card />
    </div>
  );
};

/** `card`: fields and Save bar as ONE opaque bordered card, for a form sitting directly on the page. */
export const AsCard: Story = { render: () => <CardDemo /> };
