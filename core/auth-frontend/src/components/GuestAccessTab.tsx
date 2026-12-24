import React, { useMemo, useState } from "react";
import { Check } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableValue,
  FormRow,
  OptionCard,
  OptionCardGroup,
  Panel,
  QueryErrorState,
  SettingsSaveBar,
  Spinner,
} from "@checkstack/ui";
import { accessApiRef, readyData, useApi } from "@checkstack/frontend-api";
import { AuthApi, type RoleDto } from "@checkstack/auth-common";
import { useCapabilityCatalog } from "../hooks/useCapabilityCatalog";
import { useAccessRules } from "../hooks/useAccessRules";
import { CapabilityMatrix } from "./access/CapabilityMatrix";
import { RoleChangeDiffDialog } from "./access/RoleChangeDiffDialog";
import { useRoleReviewFlow } from "./access/useRoleReviewFlow";
import {
  buildCapabilityMatrix,
  effectiveOf,
} from "./access/capability-matrix.logic";
import {
  buildGuestAreas,
  guestAccessDirty,
  guestChoiceOf,
  guestDraft,
  type GuestChoice,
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
  const [edited, setEdited] = useState<{
    choice: GuestChoice;
    selected: ReadonlySet<string>;
  }>();

  const stored = useMemo(
    () =>
      catalog
        ? {
            choice: guestChoiceOf({ catalog, role: anonymous }),
            selected: new Set(anonymous?.capabilities.added) as ReadonlySet<string>,
          }
        : undefined,
    [catalog, anonymous],
  );
  const current = edited ?? stored;

  const sections = useMemo(
    () =>
      catalog && current?.choice === "custom"
        ? buildCapabilityMatrix({
            catalog,
            selected: current.selected,
            initialEffective: new Set(anonymous?.capabilities.effective),
            held: rulesLoading ? undefined : accessRules,
            guestOnly: true,
            readOnly: !canUpdate.allowed,
          })
        : [],
    [catalog, current, anonymous, rulesLoading, accessRules, canUpdate.allowed],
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
  if (!catalog || !anonymous || !current) {
    return <Spinner label="Loading what visitors can see..." />;
  }

  const draft = guestDraft({ ...current, catalog, role: anonymous });
  const areas = buildGuestAreas({
    catalog,
    effectiveIds: [...effectiveOf({ selected: draft.addedCapabilities, catalog })],
  });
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
      <Card>
        <CardHeader>
          <CardTitle>What visitors who are not signed in can see</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="max-w-prose text-sm text-muted-foreground">
            Choose what people see before they sign in. Private systems always
            stay hidden.
          </p>
          <OptionCardGroup
            ariaLabel="What visitors can see"
            columns={2}
            value={current.choice}
            onValueChange={(choice) =>
              setEdited({
                choice,
                // Choosing by hand starts from what is chosen now.
                selected:
                  choice === "custom" && current.choice !== "custom"
                    ? new Set(draft.addedCapabilities)
                    : current.selected,
              })
            }
          >
            <OptionCard
              value="none"
              title="Nothing"
              description="They only see the sign-in page. Links to published status pages and wall screens stop working for them."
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
              onSelectedChange={(selected) => setEdited({ choice: "custom", selected })}
            />
          )}
          {canUpdate.allowed && (
            <SettingsSaveBar
              dirty={guestAccessDirty({ draft, catalog, role: anonymous })}
              pending={flow.saving}
              onSave={save}
              onDiscard={() => setEdited(undefined)}
            />
          )}
        </CardContent>
      </Card>

      {current.choice !== "custom" && (
        <Card>
          <CardHeader>
            <CardTitle>What this means</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {areas.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Visitors only see the sign-in page.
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
          </CardContent>
        </Card>
      )}

      <RoleChangeDiffDialog {...flow.dialogProps} />
    </div>
  );
};
