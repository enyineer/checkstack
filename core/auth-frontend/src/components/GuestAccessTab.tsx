import React, { useMemo, useState } from "react";
import { Check } from "lucide-react";
import {
  Checkbox,
  CopyableValue,
  DefinitionName,
  FormRow,
  Label,
  OptionCard,
  OptionCardGroup,
  Panel,
  QueryErrorState,
  SettingsSaveBar,
  Spinner,
  SettingsSection,
} from "@checkstack/ui";
import { accessApiRef, readyData, useApi } from "@checkstack/frontend-api";
import { isRuleGranted } from "@checkstack/common";
import { AuthApi, type RoleDto } from "@checkstack/auth-common";
import { useCapabilityCatalog } from "../hooks/useCapabilityCatalog";
import { useAccessRules } from "../hooks/useAccessRules";
import { CapabilityMatrix } from "./access/CapabilityMatrix";
import { RoleChangeDiffDialog } from "./access/RoleChangeDiffDialog";
import { useRoleReviewFlow } from "./access/useRoleReviewFlow";
import {
  buildCapabilityMatrix,
  describeLock,
  effectiveOf,
} from "./access/capability-matrix.logic";
import {
  describeGuestAccess,
  guestAccessDirty,
  guestDraft,
  guestSingleOptions,
  rulesOfGuestDraft,
  storedGuestSelection,
  type GuestSelection,
  type GuestSingleOption,
} from "./access/guest-access.logic";

export interface GuestAccessTabProps {
  /** Every role; the Anonymous role is the one this page edits. */
  roles: RoleDto[];
  canReadRoles: boolean;
}

/**
 * Settings > Teams and access > Guest access: what visitors who are not signed
 * in can see. One choice, one "Save changes", and the same review as any role
 * before it is written. Private systems stay hidden whatever is chosen here.
 */
export const GuestAccessTab: React.FC<GuestAccessTabProps> = ({
  roles,
  canReadRoles,
}) => {
  const accessApi = useApi(accessApiRef);
  const canUpdate = accessApi.useProcedureAccess(
    AuthApi.contract.updateCustomRole,
  );
  const catalogRead = useCapabilityCatalog({ enabled: canReadRoles });
  const catalog = readyData(catalogRead);
  const { accessRules, loading: rulesLoading } = useAccessRules();
  const anonymous = roles.find((role) => role.kind === "anonymous");
  const flow = useRoleReviewFlow({ catalog });

  // `undefined` while nothing was changed: the page then shows what is stored.
  const [edited, setEdited] = useState<GuestSelection>();

  const stored = useMemo(
    () =>
      catalog && anonymous
        ? storedGuestSelection({ catalog, role: anonymous })
        : undefined,
    [catalog, anonymous],
  );
  const current = edited ?? stored;

  const sections = useMemo(
    () =>
      catalog && stored && current?.choice === "custom"
        ? buildCapabilityMatrix({
            catalog,
            selected: current.selected,
            initialEffective: effectiveOf({ selected: stored.selected, catalog }),
            held: rulesLoading ? undefined : accessRules,
            guestOnly: true,
            readOnly: !canUpdate.allowed,
          })
        : [],
    [catalog, current, stored, rulesLoading, accessRules, canUpdate.allowed],
  );

  if (!canReadRoles) {
    return (
      <p className="text-muted-foreground">
        Your role does not let you see this.
      </p>
    );
  }
  if (catalogRead.state === "error") {
    return (
      <QueryErrorState
        error={catalogRead.error}
        onRetry={() => void catalogRead.refetch()}
        resource="what visitors can see"
      />
    );
  }
  if (!catalog || !anonymous || !stored || !current) {
    return <Spinner label="Loading what visitors can see..." />;
  }

  const draft = guestDraft({ selection: current, catalog });
  const { areas, otherRules } = describeGuestAccess({
    catalog,
    rules: rulesOfGuestDraft({ draft, catalog }),
  });
  const singles = guestSingleOptions({ catalog, stored, current });
  const save = () =>
    void flow.review({
      roleId: anonymous.id,
      name: anonymous.name,
      description: anonymous.description ?? undefined,
      draft,
      title: "Change what visitors can see?",
      onSaved: () => setEdited(undefined),
    });

  return (
    <div className="flex flex-col gap-6">
      <SettingsSection
        id="visitor-access"
        keepTitle
        title="What visitors who are not signed in can see"
      >
        <div className="flex flex-col gap-4">
          <p className="max-w-prose text-sm text-muted-foreground">
            Choose what people see before they sign in. Private systems always
            stay hidden.
          </p>
          <OptionCardGroup
            ariaLabel="What visitors can see"
            columns={2}
            value={current.choice}
            onValueChange={(choice) =>
              setEdited(
                // Choosing by hand starts from what is chosen now.
                choice === "custom" && current.choice !== "custom"
                  ? {
                      choice,
                      selected: new Set(draft.addedCapabilities),
                      extraRules: new Set(draft.extraRules),
                    }
                  : { ...current, choice },
              )
            }
          >
            <OptionCard
              value="none"
              title="Nothing"
              description="They only see the sign-in page. This also closes published status pages, public dashboards and wall screens for them."
              descriptionAs="description"
              disabled={!canUpdate.allowed}
            />
            {catalog.guestPresets.map((preset) => (
              <OptionCard
                key={preset.id}
                value={preset.id}
                title={preset.title}
                description={preset.description}
                descriptionAs="description"
                disabled={!canUpdate.allowed}
              />
            ))}
            <OptionCard
              value="custom"
              title="Choose yourself"
              description="Tick each thing they can see."
              descriptionAs="description"
              disabled={!canUpdate.allowed}
            />
          </OptionCardGroup>
          {current.choice === "custom" && (
            <CapabilityMatrix
              idPrefix="guest-cap"
              sections={sections}
              selected={current.selected}
              onSelectedChange={(selected) => setEdited({ ...current, selected })}
            />
          )}
          {current.choice === "custom" && singles.length > 0 && (
            <FormRow label="Only this, without what it normally includes" group>
              <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                {singles.map((option) => (
                  <SingleOptionRow
                    key={option.ruleId}
                    option={option}
                    checked={current.extraRules.has(option.ruleId)}
                    disabled={!canUpdate.allowed}
                    grantable={
                      rulesLoading ||
                      anonymous.accessRules.includes(option.ruleId) ||
                      isRuleGranted({ granted: accessRules, rule: option.ruleId })
                    }
                    onCheckedChange={(checked) => {
                      const extraRules = new Set(current.extraRules);
                      if (checked) extraRules.add(option.ruleId);
                      else extraRules.delete(option.ruleId);
                      setEdited({ ...current, extraRules });
                    }}
                  />
                ))}
              </ul>
            </FormRow>
          )}
          {canUpdate.allowed && (
            <SettingsSaveBar
              dirty={guestAccessDirty({ draft, catalog, role: anonymous })}
              pending={flow.saving}
              onSave={save}
              onDiscard={() => setEdited(undefined)}
            />
          )}
        </div>
      </SettingsSection>

      {current.choice !== "custom" && (
        <SettingsSection id="what-this-means" title="What this means">
          <div className="flex flex-col gap-4">
            {areas.length === 0 && otherRules.length === 0 ? (
              <p className="max-w-prose text-sm text-muted-foreground">
                Visitors only see the sign-in page. Status pages you published
                stay published, but only people who are signed in can open them.
              </p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {areas.map((area) => (
                  <Panel as="li" key={area.title}>
                    <p className="text-sm font-semibold text-foreground">
                      {area.title}
                    </p>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {area.capabilities.map((capability) => (
                        <li
                          key={capability.id}
                          className="flex items-start gap-1.5 text-xs text-muted-foreground"
                        >
                          <Check className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                          <span>{capability.title}</span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ))}
                {otherRules.length > 0 && (
                  <Panel as="li">
                    <p className="text-sm font-semibold text-foreground">
                      Detailed permissions
                    </p>
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {otherRules.map((rule) => (
                        <li
                          key={rule}
                          className="flex items-start gap-1.5 text-xs text-muted-foreground"
                        >
                          <Check className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                          <DefinitionName namespace="accessRule" id={rule} />
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </ul>
            )}
            <FormRow
              label="See it as a visitor"
              group
              hint="Open this address in a private window, where you are not signed in."
            >
              <CopyableValue
                value={`${globalThis.location?.origin ?? ""}/`}
                noun="home page address"
              />
            </FormRow>
          </div>
        </SettingsSection>
      )}

      <RoleChangeDiffDialog {...flow.dialogProps} />
    </div>
  );
};

/** One thing visitors can have on its own, ticked apart from the permissions. */
const SingleOptionRow: React.FC<{
  option: GuestSingleOption;
  checked: boolean;
  disabled: boolean;
  /** False when the administrator does not have it and so cannot give it. */
  grantable: boolean;
  onCheckedChange: (checked: boolean) => void;
}> = ({ option, checked, disabled, grantable, onCheckedChange }) => {
  const inputId = `guest-rule-${option.ruleId}`;
  const title = option.title ?? "this";
  const note = grantable
    ? option.without.length > 0
      ? `Without ${option.without.map((name) => `"${name}"`).join(" and ")}.`
      : undefined
    : describeLock({
        lock: { kind: "escalation", missing: [{ id: option.ruleId, title }] },
      });
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <div className="pt-0.5">
        <Checkbox
          id={inputId}
          checked={checked}
          disabled={disabled || !grantable}
          aria-describedby={note ? `${inputId}-note` : undefined}
          onCheckedChange={onCheckedChange}
        />
      </div>
      <div className="min-w-0 flex-1">
        <Label
          htmlFor={inputId}
          className="leading-normal text-sm font-medium text-foreground"
        >
          {option.title ?? <DefinitionName namespace="accessRule" id={option.ruleId} />}
        </Label>
        {note && (
          <p id={`${inputId}-note`} className="mt-0.5 text-xs text-muted-foreground">
            {note}
          </p>
        )}
      </div>
    </li>
  );
};
