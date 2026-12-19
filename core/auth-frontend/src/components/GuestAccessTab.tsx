import React, { useMemo, useState } from "react";
import { Check, Eye, Globe } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CopyableValue,
  Input,
  Label,
  QueryErrorState,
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
  setSectionSelection,
  toggleCapability,
} from "./access/capability-matrix.logic";
import {
  buildGuestAreas,
  guestPresetDraft,
  matchGuestPreset,
} from "./access/guest-access.logic";

export interface GuestAccessTabProps {
  /** Every role; the Anonymous role is the one this page edits. */
  roles: RoleDto[];
  canReadRoles: boolean;
}

/**
 * Settings > Teams and access > Guest access: "What can people see without
 * signing in?". Guest presets are one-click goals; the matrix below them is
 * limited to guest-safe capabilities. Every change goes through the same diff
 * review as any role. Private systems stay hidden from guests whatever is
 * chosen here.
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

  const [customOpen, setCustomOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [search, setSearch] = useState("");

  const state = useMemo(
    () =>
      catalog ? matchGuestPreset({ catalog, role: anonymous }) : undefined,
    [catalog, anonymous],
  );
  const areas = useMemo(
    () =>
      catalog && anonymous
        ? buildGuestAreas({
            catalog,
            effectiveIds: anonymous.capabilities.effective,
          })
        : [],
    [catalog, anonymous],
  );
  const initialEffective = useMemo(
    () => new Set(anonymous?.capabilities.effective),
    [anonymous],
  );

  const sections = useMemo(
    () =>
      catalog
        ? buildCapabilityMatrix({
            catalog,
            selected,
            initialEffective,
            held: rulesLoading ? undefined : accessRules,
            guestOnly: true,
            readOnly: !canUpdate.allowed,
            search,
          })
        : [],
    [catalog, selected, initialEffective, rulesLoading, accessRules, canUpdate.allowed, search],
  );

  if (!canReadRoles) {
    return (
      <p className="text-muted-foreground">
        You don't have access to view guest access.
      </p>
    );
  }
  if (catalogRead.state === "error") {
    return (
      <QueryErrorState
        error={catalogRead.error}
        onRetry={() => void catalogRead.refetch()}
        resource="guest access"
      />
    );
  }
  if (!catalog || !anonymous || !state) {
    return <p className="text-muted-foreground">Loading guest access...</p>;
  }

  const apply = ({
    presetId,
  }: {
    presetId: string | undefined;
  }): void => {
    const preset = catalog.guestPresets.find((p) => p.id === presetId);
    void flow.review({
      roleId: anonymous.id,
      name: anonymous.name,
      description: anonymous.description ?? undefined,
      draft: guestPresetDraft({ preset, role: anonymous }),
      title: preset
        ? `Let guests see "${preset.title}"?`
        : "Turn off guest access?",
      confirmLabel: preset ? "Apply" : "Turn off",
    });
  };

  const openCustom = () => {
    setSelected(
      new Set(anonymous.capabilities.added),
    );
    setCustomOpen(true);
  };

  const reviewCustom = () => {
    void flow.review({
      roleId: anonymous.id,
      name: anonymous.name,
      description: anonymous.description ?? undefined,
      draft: {
        basePreset: "none",
        addedCapabilities: [...selected].toSorted(),
        removedCapabilities: [],
        extraRules: [...anonymous.extraRules],
      },
      title: "Change what guests can see?",
      confirmLabel: "Apply",
      onSaved: () => setCustomOpen(false),
    });
  };

  const homeUrl =
    globalThis.location === undefined
      ? "/"
      : `${globalThis.location.origin}/`;
  const currentPresetId = state.kind === "preset" ? state.preset.id : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>What can people see without signing in?</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="max-w-prose text-sm text-muted-foreground">
            Guests are visitors who are not signed in. Pick a goal and the
            matching capabilities are set for you. Private systems stay hidden
            from guests whatever you choose. Published status pages and wall
            screens shared by link only open for guests while their capability
            is on: &ldquo;Published pages only&rdquo; and &ldquo;Status
            overview&rdquo; include them, the other goals do not.
          </p>

          <ul className="grid gap-3 md:grid-cols-2">
            <li>
              <GuestChoiceCard
                id="none"
                title="No guest access"
                description="Guests see nothing. Published status pages and wall screens shared by link stop opening for people who are not signed in."
                current={state.kind === "none"}
                disabled={!canUpdate.allowed || state.kind === "none"}
                onApply={() => apply({ presetId: undefined })}
              />
            </li>
            {catalog.guestPresets.map((preset) => (
              <li key={preset.id}>
                <GuestChoiceCard
                  id={preset.id}
                  title={preset.title}
                  description={preset.description}
                  current={currentPresetId === preset.id}
                  disabled={
                    !canUpdate.allowed || currentPresetId === preset.id
                  }
                  onApply={() => apply({ presetId: preset.id })}
                />
              </li>
            ))}
          </ul>

          {state.kind === "custom" && (
            <Alert variant="info">
              <AlertContent>
                <AlertDescription>
                  Guests currently have a hand-picked set of capabilities that
                  matches none of these goals. Applying a goal replaces it.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>What a guest sees today</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {areas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing. Guests who open Checkstack land on the sign-in page, and
              published status pages and wall screens shared by link do not
              open for them.
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {areas.map((area) => (
                <li
                  key={area.pluginId}
                  className="rounded-lg border border-border bg-card p-3"
                >
                  <p className="text-sm font-semibold text-foreground">
                    {area.title}
                  </p>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {area.capabilities.map((capability) => (
                      <li
                        key={capability.id}
                        className="flex items-start gap-1.5 text-xs text-muted-foreground"
                      >
                        <Check
                          className="mt-0.5 h-3 w-3 shrink-0"
                          aria-hidden
                        />
                        <span>
                          <span className="text-foreground">
                            {capability.title}.
                          </span>{" "}
                          {capability.description}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}

          <Alert variant="info">
            <AlertIcon>
              <Eye className="h-4 w-4" />
            </AlertIcon>
            <AlertContent>
              <AlertDescription>
                <span className="font-medium text-foreground">
                  Preview as guest.
                </span>{" "}
                The list above is exactly what the guest role allows. To see
                the real pages, open this address in a private window where you
                are not signed in. Your own browser shows your signed-in view.
              </AlertDescription>
              <CopyableValue
                value={homeUrl}
                label="Home page link"
                className="mt-2"
              />
            </AlertContent>
          </Alert>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Choose capabilities yourself</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {customOpen ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <p className="max-w-prose text-xs text-muted-foreground">
                  Only guest-safe capabilities are listed. Capabilities that
                  show data to signed-in people only cannot be given to guests.
                </p>
                <div className="grid gap-1">
                  <Label htmlFor="guest-capability-search" className="sr-only">
                    Search capabilities
                  </Label>
                  <Input
                    id="guest-capability-search"
                    className="w-full sm:w-64"
                    placeholder="Search by task"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>
              <CapabilityMatrix
                idPrefix="guest-cap"
                sections={sections}
                onToggle={({ row, on }) =>
                  setSelected((s) => toggleCapability({ selected: s, row, on }))
                }
                onToggleSection={({ section, on }) =>
                  setSelected((s) =>
                    setSectionSelection({ selected: s, section, on }),
                  )
                }
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setCustomOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={reviewCustom}
                  disabled={!canUpdate.allowed}
                >
                  Review changes
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-prose text-sm text-muted-foreground">
                None of the goals fits? Tick the guest-safe capabilities one by
                one.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!canUpdate.allowed}
                onClick={openCustom}
              >
                <Globe className="mr-2 h-4 w-4" />
                Choose capabilities
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <RoleChangeDiffDialog {...flow.dialogProps} />
    </div>
  );
};

const GuestChoiceCard: React.FC<{
  id: string;
  title: string;
  description: string;
  current: boolean;
  disabled: boolean;
  onApply: () => void;
}> = ({ id, title, description, current, disabled, onApply }) => (
  <div
    className={`flex h-full flex-col gap-2 rounded-lg border bg-card p-[var(--d-pad)] ${
      current ? "border-border-strong" : "border-border"
    }`}
  >
    <div className="flex items-center gap-2">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {current && <Badge variant="outline">Current</Badge>}
    </div>
    <p className="text-xs text-muted-foreground">{description}</p>
    <div className="mt-auto flex justify-end">
      <Button
        type="button"
        size="sm"
        variant={current ? "secondary" : "primary"}
        disabled={disabled}
        onClick={onApply}
        aria-label={`${current ? "In use" : "Apply"}: ${title}`}
        data-guest-preset={id}
      >
        {current ? "In use" : "Apply"}
      </Button>
    </div>
  </div>
);
