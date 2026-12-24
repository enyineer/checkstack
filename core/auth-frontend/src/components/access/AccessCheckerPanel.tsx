import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SegmentedControl,
  FormRow,
  QueryErrorState,
  Spinner,
} from "@checkstack/ui";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  authAccess,
  AuthApi,
  type RoleDto,
} from "@checkstack/auth-common";
import { authApiRef } from "../../api";
import { lowerLabel } from "../../lib/grant-label.logic";
import { useCapabilityCatalog } from "../../hooks/useCapabilityCatalog";
import { ResourcePickerCombobox, type PickedResource } from "../ResourcePickerCombobox";
import { CapabilityPicker } from "./CapabilityPicker";
import { ExplainResultView } from "./ExplainResultView";
import {
  availablePrincipalTypes,
  buildCheckerResultModel,
  buildExplainInput,
  CHECKER_ACTION_LABELS,
  CHECKER_PRINCIPAL_LABELS,
  CHECKER_PRINCIPAL_SHORT_LABELS,
  EMPTY_CHECKER_FORM,
  formFromSearchParams,
  type CheckerAction,
  type CheckerForm,
  type CheckerPrincipalType,
} from "./access-checker.logic";

export interface AccessCheckerPanelProps {
  roles: RoleDto[];
  canReadRoles: boolean;
}

interface Choice {
  id: string;
  label: string;
}

/**
 * Settings > Teams and access > Access checker: pick WHO (a user, application,
 * team, role or a visitor) and WHAT (something in general, or one item) and
 * get the traced answer from `auth.explainAccess`: allowed or denied, every
 * source, every blocker and the cheapest fix. Links can prefill the form with
 * `?principal=user&id=...&capability=...`.
 */
export const AccessCheckerPanel: React.FC<AccessCheckerPanelProps> = ({
  roles,
  canReadRoles,
}) => {
  const authApi = useApi(authApiRef);
  const accessApi = useApi(accessApiRef);
  const authClient = usePluginClient(AuthApi);
  const session = authApi.useSession();
  const [searchParams] = useSearchParams();

  const canReadUsers = accessApi.useAccess(authAccess.users.read).allowed;
  const canReadTeams = accessApi.useAccess(authAccess.teams.read).allowed;
  const canListApplications = accessApi.useAccess(authAccess.applications).allowed;
  const canManageTeams = accessApi.useAccess(authAccess.teams.manage).allowed;
  const available = availablePrincipalTypes({
    canReadRoles,
    canReadUsers,
    canReadTeams,
    canListApplications,
  });

  const [form, setForm] = useState<CheckerForm>(() => ({
    ...EMPTY_CHECKER_FORM,
    principalType: available.user ? "user" : "role",
    ...formFromSearchParams({ search: searchParams }),
  }));
  const set = (patch: Partial<CheckerForm>) =>
    setForm((f) => ({ ...f, ...patch }));

  // A prefilled link may arrive before the caller's rights resolve; fall back to
  // the first principal type they may actually ask about.
  const principalAllowed = available[form.principalType];
  const fallbackType = (
    ["user", "application", "team", "role", "guest"] as const
  ).find((type) => available[type]);
  useEffect(() => {
    if (!principalAllowed && fallbackType) {
      setForm((f) => ({ ...f, principalType: fallbackType, principalId: "" }));
    }
  }, [principalAllowed, fallbackType]);

  // Picker options only (a neutral fallback): a failed or denied read
  // offers no choices, and the result card reports the check itself.
  const catalog = readyData(useCapabilityCatalog({ enabled: canReadRoles }));
  const users = readyData(
    authClient.getUsers.useGatedQuery(
      {},
      { enabled: available.user && form.principalType === "user" },
    ),
  );
  const applications = readyData(
    authClient.getApplications.useGatedQuery(
      {},
      { enabled: available.application && form.principalType === "application" },
    ),
  );
  const teams = readyData(
    authClient.getTeams.useGatedQuery(
      {},
      { enabled: available.team && form.principalType === "team" },
    ),
  );
  const kinds = readyData(
    authClient.getResourceKinds.useGatedQuery(
      {},
      { enabled: form.targetKind === "object" },
    ),
  );

  const [picked, setPicked] = useState<PickedResource | null>(null);
  const request = buildExplainInput({ form });
  const [submitted, setSubmitted] = useState<
    Extract<ReturnType<typeof buildExplainInput>, { ok: true }>["input"] | undefined
  >();
  const result = authClient.explainAccess.useGatedQuery(
    submitted ?? {
      principal: { type: "guest" },
      target: { capabilityId: "none" },
    },
    { enabled: submitted !== undefined },
  );

  const principalChoices = ((): Choice[] => {
    switch (form.principalType) {
      case "user": {
        const me = session.data?.user?.id;
        return (users ?? [])
          .map((u) => ({
            id: u.id,
            label: `${u.name || u.email}${u.id === me ? " (you)" : ""}${u.name ? ` - ${u.email}` : ""}`,
          }))
          .toSorted((a, b) => a.label.localeCompare(b.label));
      }
      case "application": {
        return (applications ?? []).map((a) => ({ id: a.id, label: a.name }));
      }
      case "team": {
        return (teams ?? []).map((t) => ({ id: t.id, label: t.name }));
      }
      case "role": {
        return roles.map((r) => ({ id: r.id, label: r.name }));
      }
      default: {
        return [];
      }
    }
  })();

  const principalOptions = (
    ["user", "application", "team", "role", "guest"] as CheckerPrincipalType[]
  )
    .filter((type) => available[type])
    .map((type) => ({
      value: type,
      label: CHECKER_PRINCIPAL_SHORT_LABELS[type],
    }));

  if (!canReadRoles) {
    return (
      <p className="text-muted-foreground">
        Your role does not let you use the access checker.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Why can or can't someone do this?</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium text-foreground">
              Who
            </legend>
            <SegmentedControl
              ariaLabel="Who"
              value={form.principalType}
              options={principalOptions}
              onValueChange={(principalType) =>
                set({ principalType, principalId: "" })
              }
            />
            {form.principalType !== "guest" && (
              <ChoiceSelect
                id="checker-principal"
                label={CHECKER_PRINCIPAL_SHORT_LABELS[form.principalType]}
                placeholder={`Choose ${CHECKER_PRINCIPAL_LABELS[form.principalType].toLowerCase()}`}
                value={form.principalId}
                choices={principalChoices}
                onChange={(principalId) => set({ principalId })}
              />
            )}
            {form.principalType === "guest" && (
              <p className="text-xs text-muted-foreground">
                What visitors who are not signed in can do is set on the Visitors
                page.
              </p>
            )}
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium text-foreground">
              Wants to
            </legend>
            <SegmentedControl
              ariaLabel="What they want to do"
              value={form.targetKind}
              options={[
                { value: "capability", label: "Do something in general" },
                { value: "object", label: "Change a specific item" },
              ]}
              onValueChange={(targetKind) => set({ targetKind })}
            />
            {form.targetKind === "capability" ? (
              <FormRow label="What they want to do" htmlFor="checker-capability">
                <CapabilityPicker
                  id="checker-capability"
                  catalog={catalog}
                  value={form.capabilityId || null}
                  onChange={(capabilityId) => set({ capabilityId })}
                />
              </FormRow>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                <ChoiceSelect
                  id="checker-object-type"
                  label="Kind of thing"
                  placeholder="Choose a kind"
                  value={form.objectType}
                  choices={(kinds?.kinds ?? []).map((k) => ({
                    id: k.resourceType,
                    label: k.label,
                  }))}
                  onChange={(objectType) => {
                    setPicked(null);
                    set({ objectType, objectId: "" });
                  }}
                />
                <ChoiceSelect
                  id="checker-action"
                  label="Action"
                  placeholder="Choose an action"
                  value={form.action}
                  choices={(
                    Object.keys(CHECKER_ACTION_LABELS) as CheckerAction[]
                  ).map((action) => ({
                    id: action,
                    label: CHECKER_ACTION_LABELS[action],
                  }))}
                  onChange={(action) => set({ action: action as CheckerAction })}
                />
                <div className="grid gap-2 sm:col-span-2">
                  <Label htmlFor="checker-object-id">Which one</Label>
                  {canManageTeams && form.objectType !== "" ? (
                    <ResourcePickerCombobox
                      resourceType={form.objectType}
                      excludeIds={[]}
                      noun={lowerLabel({
                        label:
                          kinds?.kinds.find((k) => k.resourceType === form.objectType)
                            ?.label ?? "thing",
                      })}
                      value={
                        picked ??
                        (form.objectId === ""
                          ? null
                          : { id: form.objectId, name: form.objectId })
                      }
                      onValueChange={(next) => {
                        setPicked(next);
                        set({ objectId: next?.id ?? "" });
                      }}
                    />
                  ) : (
                    <Input
                      id="checker-object-id"
                      value={form.objectId}
                      onChange={(e) => set({ objectId: e.target.value })}
                      placeholder="Its ID, from the address of its page"
                    />
                  )}
                </div>
              </div>
            )}
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={!request.ok}
              onClick={() => request.ok && setSubmitted(request.input)}
            >
              Check access
            </Button>
            {!request.ok && (
              <p className="text-xs text-muted-foreground">
                {request.missing}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {submitted && (
        <Card>
          <CardHeader>
            <CardTitle>Result</CardTitle>
          </CardHeader>
          <CardContent>
            {result.state === "error" ? (
              <QueryErrorState
                compact
                error={result.error}
                resource="the answer"
                onRetry={() => void result.refetch()}
              />
            ) : result.state === "denied" ? (
              <p className="text-sm text-muted-foreground">
                You cannot check this access.
              </p>
            ) : result.state === "ready" ? (
              <ExplainResultView
                model={buildCheckerResultModel({ output: result.data })}
              />
            ) : (
              <Spinner label="Checking..." />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

const ChoiceSelect: React.FC<{
  id: string;
  label: string;
  placeholder: string;
  value: string;
  choices: Choice[];
  onChange: (id: string) => void;
}> = ({ id, label, placeholder, value, choices, onChange }) => (
  <div className="grid gap-2">
    <Label htmlFor={id}>{label}</Label>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {choices.length === 0 ? (
          <SelectItem value="_none" disabled>
            Nothing to choose from
          </SelectItem>
        ) : (
          choices.map((choice) => (
            <SelectItem key={choice.id} value={choice.id}>
              {choice.label}
            </SelectItem>
          ))
        )}
      </SelectContent>
    </Select>
  </div>
);
