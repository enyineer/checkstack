/**
 * Shared fixtures of the step editor's component tests and stories: a flow, a
 * trace, a stand-in host and a controlled form around `HttpStepsField`.
 */
import React from "react";
import {
  CollectorEditorHostProvider,
  type CollectorTestState,
  type HostRuleEditorProps,
} from "@checkstack/healthcheck-common";
import type { FieldIssue, FieldRendererProps } from "@checkstack/frontend-api";
import type { FlowStep, RequestStep } from "@checkstack/healthcheck-http-common";
import { HttpStepsField } from "../../src/HttpStepsField";

export const loginStep: RequestStep = {
  type: "request",
  id: "log_in",
  name: "Log in",
  method: "POST",
  url: "https://api.example.com/login",
  headers: [{ name: "Content-Type", value: "application/json" }],
  body: '{"user":"monitor","password":"${{ env.API_PASSWORD }}"}',
  extract: [{ from: "jsonPath", expression: "$.token", variable: "token" }],
  assertions: [{ id: "rule-1", field: "statusCode", operator: "equals", value: 200 }],
};

export const profileStep: RequestStep = {
  type: "request",
  id: "who_am_i",
  name: "Who am I",
  method: "GET",
  url: "https://api.example.com/api/me",
  headers: [{ name: "Authorization", value: "Bearer ${{ steps.log_in.token }}" }],
  extract: [{ from: "jsonPath", expression: "$.id", variable: "user_id" }],
};

export const logoutStep: RequestStep = {
  type: "request",
  id: "log_out",
  name: "Log out",
  method: "POST",
  url: "https://api.example.com/logout/${{ steps.who_am_i.user_id }}",
};

export const flow: RequestStep[] = [loginStep, profileStep, logoutStep];

export const flowSecretEnv = { API_PASSWORD: "${{ secrets.api_password }}" };

/** The `trace` field of a flow whose second step answered 401. */
export const failedTrace = JSON.stringify({
  version: 1,
  steps: [
    {
      id: "log_in",
      name: "Log in",
      status: "passed",
      request: {
        method: "POST",
        url: "https://api.example.com/login",
        headers: { "content-type": "application/json", authorization: "••••••" },
        body: '{"user":"monitor","password":"••••••"}',
      },
      response: {
        statusCode: 200,
        statusText: "OK",
        headers: { "content-type": "application/json" },
        body: '{"token":"••••••"}',
        bodyBytes: 20,
      },
      responseTimeMs: 118,
      extracted: { token: "••••••" },
    },
    {
      id: "who_am_i",
      name: "Who am I",
      status: "failed",
      failure: "statusCode equals 200 failed (it was 401)",
      request: { method: "GET", url: "https://api.example.com/api/me", headers: { authorization: "••••••" } },
      response: { statusCode: 401, statusText: "Unauthorized", headers: {}, body: '{"error":"expired"}', bodyBytes: 19 },
      responseTimeMs: 64,
    },
    { id: "log_out", name: "Log out", status: "skipped" },
  ],
});

export const passedTrace = JSON.stringify({
  version: 1,
  steps: [
    {
      id: "log_in",
      name: "Log in",
      status: "passed",
      response: { statusCode: 200, statusText: "OK", headers: {}, body: '{"token":"••••••"}', bodyBytes: 20 },
      responseTimeMs: 118,
      extracted: { token: "••••••" },
    },
    {
      id: "who_am_i",
      name: "Who am I",
      status: "passed",
      response: { statusCode: 200, statusText: "OK", headers: {}, body: '{"id":"42"}', bodyBytes: 11 },
      responseTimeMs: 64,
      extracted: { user_id: "42" },
    },
    {
      id: "log_out",
      name: "Log out",
      status: "passed",
      response: { statusCode: 204, statusText: "No Content", headers: {}, body: "", bodyBytes: 0 },
      responseTimeMs: 31,
    },
  ],
});

/** A stand-in for the health check editor's rule editor (the real one lives in healthcheck-frontend). */
export const StandInRuleEditor: React.FC<HostRuleEditorProps> = ({ value, idPrefix }) => (
  <div data-testid={`${idPrefix}-stand-in`} className="rounded-md border border-border bg-card p-2 text-xs">
    {value.length === 0 ? "No rules" : `${value.length} rule${value.length === 1 ? "" : "s"}`}
  </div>
);

const NO_RESULT = undefined as CollectorTestState["result"];

export function testState(patch: Partial<CollectorTestState> = {}): CollectorTestState {
  return {
    run: async () => NO_RESULT,
    result: NO_RESULT,
    running: false,
    canRun: true,
    stale: false,
    ...patch,
  };
}

export interface FormState {
  steps: FlowStep[] | undefined;
  secretEnv: Record<string, string> | undefined;
}

/** A controlled form around the field, with the host the health check editor provides. */
export const FieldHarness: React.FC<{
  initial?: Partial<FormState>;
  test?: CollectorTestState;
  noHost?: boolean;
  noFormChange?: boolean;
  issues?: FieldIssue[];
  secretNames?: readonly string[];
  disabled?: boolean;
  onState?: (state: FormState) => void;
  reportIssues?: (issues: readonly FieldIssue[]) => void;
  completionProvider?: FieldRendererProps<FlowStep[]>["completionProvider"];
}> = ({
  initial,
  test,
  noHost = false,
  noFormChange = false,
  issues = [],
  secretNames = ["api_password", "service_token"],
  disabled,
  onState,
  reportIssues,
  completionProvider,
}) => {
  const [state, setState] = React.useState<FormState>({
    steps: initial && "steps" in initial ? initial.steps : flow,
    secretEnv: initial && "secretEnv" in initial ? initial.secretEnv : flowSecretEnv,
  });
  const update = (next: FormState) => {
    setState(next);
    onState?.(next);
  };
  const props: FieldRendererProps<FlowStep[]> = {
    id: "steps",
    label: "Steps",
    value: state.steps,
    onChange: (steps) => update({ ...state, steps }),
    ...(noFormChange
      ? {}
      : {
          onFormChange: ({ patch }) =>
            update({
              steps: "steps" in patch ? (patch.steps as FlowStep[]) : state.steps,
              secretEnv: "secretEnv" in patch ? (patch.secretEnv as FormState["secretEnv"]) : state.secretEnv,
            }),
        }),
    required: true,
    invalid: false,
    issues,
    disabled,
    schema: {},
    options: {},
    formValues: { steps: state.steps, secretEnv: state.secretEnv },
    hostValues: {},
    secretNames,
    ...(reportIssues ? { reportIssues } : {}),
    ...(completionProvider ? { completionProvider } : {}),
  };
  const field = <HttpStepsField {...props} />;
  return noHost ? (
    field
  ) : (
    <CollectorEditorHostProvider
      value={{
        entryId: "entry-1",
        test: test ?? testState(),
        RuleEditor: StandInRuleEditor,
        showAllIssues: true,
      }}
    >
      {field}
    </CollectorEditorHostProvider>
  );
};
