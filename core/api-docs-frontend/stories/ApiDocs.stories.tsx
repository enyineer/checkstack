import type { Meta, StoryObj } from "@storybook/react";
import { z } from "zod";
import type { EndpointDetail } from "@checkstack/api-docs-common";
import { EndpointDetailPanel } from "../src/EndpointDetailPanel";

/** The API reference endpoint panel (its schemas use the shared viewer in `@checkstack/ui`). */
const meta: Meta = {
  title: "API reference/Endpoint panel",
  parameters: { layout: "padded" },
};
export default meta;

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    target: "draft-2020-12",
  }) as Record<string, unknown>;
}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="max-w-3xl">{children}</div>
);

const detail: EndpointDetail = {
  id: "incident.createIncident",
  plugin: "incident",
  pluginTitle: "Incidents",
  procedure: "createIncident",
  version: 1,
  method: "POST",
  path: "/rest/incident/v1/createIncident",
  summary: "Open a new incident",
  effect: "mutate",
  userType: "authenticated",
  externallyAccessible: true,
  accessRules: ["incident.incident.manage"],
  gate: { kind: "none" },
  description: "Creates an incident for one or more systems and **notifies subscribers**.",
  sideEffects: ["Notifies subscribers of the affected systems.", "Appears on the status page."],
  notes: ["Resolve it with `resolveIncident` when the impact ends."],
  errors: [
    { code: "BAD_REQUEST", when: "The input does not match the schema." },
    { code: "FORBIDDEN", when: "Neither a global rule nor a team grant covers the systems." },
  ],
  idempotent: false,
  authorization: {
    summary: "Requires `incident.incident.manage`, or manage on every affected system.",
    globalRules: ["incident.incident.manage"],
    instance: ["A team that manages the affected system may create it (team grant)."],
    handlerNote: "Each affected system must be readable by the caller.",
  },
  inputEncoding: "body",
  inputSchema: jsonSchema(z.object({ title: z.string(), systemIds: z.array(z.string()) })),
  outputSchema: jsonSchema(z.object({ id: z.string() })),
  exampleInput: { title: "Checkout slow", systemIds: ["00000000-0000-4000-8000-000000000001"] },
  exampleOutput: { id: "00000000-0000-4000-8000-000000000002" },
  examples: [],
  requests: { url: "", curl: "", fetch: "", sdk: "" },
  sdkCall: "client.incident.createIncident(input)",
};

export const EndpointDetailWrite: StoryObj = {
  name: "Endpoint detail (write, team-scoped caller)",
  render: () => (
    <Frame>
      <EndpointDetailPanel
        detail={detail}
        availability={{ available: true, via: "team-grant", reason: "You manage a team that owns a system." }}
      />
    </Frame>
  ),
};

export const EndpointDetailNoAccess: StoryObj = {
  name: "Endpoint detail (no access, deprecated)",
  render: () => (
    <Frame>
      <EndpointDetailPanel
        detail={{ ...detail, deprecated: { since: "1.2.0", removeIn: "2.0", use: "incident.open" } }}
        availability={{ available: false, reason: "You hold neither the global rule nor a team grant." }}
      />
    </Frame>
  ),
};
