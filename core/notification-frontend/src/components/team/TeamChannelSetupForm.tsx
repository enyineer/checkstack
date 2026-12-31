import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { userFacingErrorText, lucideIconSchema, resolveRoute, CHANGES_SAVED } from "@checkstack/common";
import { readyData, useBreadcrumbLabel, usePluginClient } from "@checkstack/frontend-api";
import {
  applySchemaDefaults,
  ConnectorSetupLayout,
  ConnectorTypePicker,
  configSaveErrors,
  type FieldErrorMap,
  EditorSection,
  prepareConfigSubmit,
  schemaSectionIssues,
  useAjvReady,
  splitSchemaSections,
  useConnectorSetup,
  useUnsavedChangesGuard,
  type ConnectorTypeOption,
  type EditorSectionProps,
  type JsonSchema,
} from "@checkstack/ui";
import {
  DEFAULT_TEAM_CHANNEL_SCHEDULE,
  NotificationApi,
  type TeamChannel,
  type TeamChannelCodeResult,
  type TeamChannelSchedule,
  type TeamChannelStrategy,
} from "@checkstack/notification-common";
import { TeamDestinationFields } from "./TeamDestinationFields";
import { TeamScheduleFields } from "./TeamScheduleFields";
import { TeamVerifyFields, type TeamChannelChallenge } from "./TeamVerifyFields";
import {
  addressChanged,
  createDirty,
  nextCodeAt,
  primaryAction,
  saveSummary,
  scheduleChanged,
  sectionHint,
  setupIssues,
  stepPosition,
  teamChannelKeptSecrets,
  TEAM_CHANNEL_FIELD_PREFIX,
  TEAM_CHANNEL_PREFIX,
  TEAM_CHANNEL_SECTIONS,
  type TeamChannelAction,
  type TeamChannelProgress,
  type TeamChannelSectionId,
} from "./teamChannelSetup.logic";
import {
  codeResultMessage,
  confirmFailureMessage,
  describeTeamSchedule,
  editPatch,
  scheduleProblem,
  toEditDraft,
} from "./teamChannels.logic";

/** No schema sections: the page lays out its own Destination section. */
const NO_SCHEMA_SECTIONS: JsonSchema = { type: "object", properties: {} };

/** The page's own sections, in the order the flow walks them. */
const EXTRA_SECTIONS = TEAM_CHANNEL_SECTIONS;

type SectionBase = Omit<EditorSectionProps, "children">;

/**
 * Props of a section the flow cannot use yet: collapsed with the hint as its
 * summary and no "Edit" button (that needs `onExpandedChange`).
 */
function lockedSection({ base, hint }: { base: SectionBase; hint: string }): SectionBase {
  return {
    anchor: base.anchor,
    title: base.title,
    collapsible: true,
    expanded: false,
    summary: hint,
    ...(base.issueCount === undefined ? {} : { issueCount: base.issueCount }),
  };
}

function strategyOptions({
  strategies,
  locked,
}: {
  strategies: readonly TeamChannelStrategy[];
  locked: boolean;
}): ConnectorTypeOption[] {
  return strategies.map((strategy) => ({
    id: strategy.qualifiedId,
    label: strategy.displayName,
    icon: lucideIconSchema.parse(strategy.icon ?? "Hash"),
    ...(strategy.description ? { description: strategy.description } : {}),
    ...(locked ? { disabled: true } : {}),
  }));
}

/** Where the page returns to: the team's page, which lists its channels. */
export function teamPagePath({ teamId }: { teamId: string }): string {
  return `${resolveRoute(authRoutes.routes.teams)}?team=${encodeURIComponent(teamId)}`;
}

/**
 * Add a team channel or edit one, on a full page built on the connector setup
 * kit. Adding walks Type, Destination, Verify and Delivery: the primary action
 * adds the channel and sends its code, confirms the code, then saves the
 * delivery. Editing opens every section; the type is fixed. Mounted once its
 * data is ready, so the draft seeds once.
 */
export function TeamChannelSetupForm({
  mode,
  teamId,
  strategies,
  channel,
  allowed,
}: {
  mode: "create" | "edit";
  teamId: string;
  strategies: readonly TeamChannelStrategy[];
  /** The channel being edited (kept fresh by its query). */
  channel: TeamChannel | undefined;
  allowed: boolean;
}) {
  const navigate = useNavigate();
  const client = usePluginClient(NotificationApi);

  // --- The draft -----------------------------------------------------------
  const [typeId, setTypeId] = useState<string | undefined>(channel?.strategyQualifiedId);
  const strategy = strategies.find((entry) => entry.qualifiedId === typeId);
  const schema = strategy?.addressSchema;
  // Only secrets the channel really stores are kept on a blank input.
  const keptSecrets = useMemo(
    () => teamChannelKeptSecrets({ mode, channel }),
    [mode, channel],
  );
  const seedAddress = (nextSchema: JsonSchema | undefined, value: Record<string, unknown>) =>
    nextSchema ? applySchemaDefaults({ schema: nextSchema, value }).value : value;
  // The address the draft is compared with: the stored one (edit), the type's
  // defaults (create), moved forward when a save stores the draft.
  const [savedAddress, setSavedAddress] = useState<Record<string, unknown>>(() =>
    seedAddress(schema, { ...channel?.address }),
  );
  const [address, setAddress] = useState<Record<string, unknown>>(savedAddress);
  const [name, setName] = useState(channel?.name ?? "");
  const [schedule, setSchedule] = useState<TeamChannelSchedule>(
    () => structuredClone(channel?.schedule ?? DEFAULT_TEAM_CHANNEL_SCHEDULE),
  );
  const [enabled, setEnabled] = useState(channel?.enabled ?? true);
  const [formError, setFormError] = useState<string>();
  const [addressErrors, setAddressErrors] = useState<FieldErrorMap>({});

  // --- The flow ------------------------------------------------------------
  const [createdId, setCreatedId] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  const [challenge, setChallenge] = useState<TeamChannelChallenge>();
  const [resendAt, setResendAt] = useState<number>();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string>();
  const channelId = channel?.id ?? createdId;
  const progress: TeamChannelProgress = {
    mode,
    typeChosen: typeId !== undefined,
    created: channelId !== undefined,
    codeSent: challenge?.challengeId !== undefined,
    verified: channel ? channel.verified : confirmed,
  };

  const addressTouched = mode === "edit" && addressChanged({ initial: savedAddress, value: address });
  const patch = channel
    ? editPatch({
        channel,
        draft: { ...toEditDraft(channel), name, address, addressTouched, schedule, enabled },
      })
    : undefined;
  const draftDirty = patch !== undefined;
  const action = primaryAction({ progress, draftDirty, addressTouched });

  const ajvReady = useAjvReady(); // issues validate with lazily loaded Ajv
  const addressIssues = useMemo(
    () =>
      schema
        ? schemaSectionIssues({
            sections: splitSchemaSections({ schema }),
            value: address,
            keptSecrets,
            idPrefix: TEAM_CHANNEL_FIELD_PREFIX,
          }).map((issue) => ({ ...issue, section: "destination" as const }))
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ajvReady re-derives the issues once Ajv has loaded
    [schema, address, keptSecrets, ajvReady],
  );
  const issues = setupIssues({
    progress,
    action,
    name,
    addressIssues,
    addressTouched,
    code,
    scheduleProblem: scheduleProblem({ schedule }),
  });

  const setup = useConnectorSetup({
    prefix: TEAM_CHANNEL_PREFIX,
    mode,
    schema: undefined,
    value: {},
    idPrefix: TEAM_CHANNEL_FIELD_PREFIX,
    typeId,
    extraSections: EXTRA_SECTIONS,
    extraIssues: issues,
    hasStatus: mode === "edit",
  });
  const { editor } = setup;
  useBreadcrumbLabel({ routeId: "notification.teamChannelEdit", label: channel?.name });
  // Name the team the channel belongs to (the page never says which one otherwise).
  const teamRead = usePluginClient(AuthApi).getTeam.useGatedQuery({ teamId });
  const teamName = readyData(teamRead)?.name;
  const createTitle = teamName ? `New channel for ${teamName}` : "New team channel";
  useBreadcrumbLabel({ routeId: "notification.teamChannelNew", label: createTitle });

  // --- Leaving -------------------------------------------------------------
  const dirty =
    mode === "edit"
      ? draftDirty
      : createDirty({
          progress,
          name,
          addressDirty: addressChanged({ initial: savedAddress, value: address }),
          scheduleDirty: scheduleChanged({ schedule }),
        });
  const waitingForCode = mode === "create" && progress.created && !progress.verified;
  const guard = useUnsavedChangesGuard({
    dirty,
    unfinished: waitingForCode
      ? {
          name: "confirming the channel",
          effect:
            "It was created, but it receives nothing until you confirm its code. You can finish later with its Edit button on the team page.",
        }
      : undefined,
  });
  const back = () => void navigate(teamPagePath({ teamId }));
  const leave = async () => {
    if (await guard.confirmDiscard()) back();
  };

  // --- Mutations ------------------------------------------------------------
  const create = client.createTeamChannel.useGatedMutation({
    toast: { fail: "Could not create the channel" },
  });
  const update = client.updateTeamChannel.useGatedMutation({
    ...(channelId ? { gateInput: { id: channelId } } : {}),
    toast: { ok: CHANGES_SAVED, fail: "Could not change the channel" },
  });
  const sendCode = client.sendTeamChannelCode.useGatedMutation({
    ...(channelId ? { gateInput: { id: channelId } } : {}),
    toast: { fail: "Could not send a code" },
  });
  const confirm = client.confirmTeamChannel.useGatedMutation({
    ...(channelId ? { gateInput: { id: channelId } } : {}),
    toast: { fail: "Could not check the code" },
  });
  const saving = create.isPending || update.isPending || sendCode.isPending || confirm.isPending;
  const permitted =
    allowed &&
    (create.allowed || create.accessLoading) &&
    (update.allowed || update.accessLoading);

  const showCodeResult = (result: TeamChannelCodeResult) => {
    const { ok, message } = codeResultMessage(result);
    setChallenge({
      ok,
      note: message,
      ...(result.status === "sent" ? { challengeId: result.challengeId } : {}),
    });
    setResendAt(nextCodeAt({ result, now: Date.now() }));
    setCode("");
    setCodeError(undefined);
    editor.setExpanded("verify", true);
    editor.jumpTo(editor.anchorOf("verify"));
  };

  const addChannel = async () => {
    if (!typeId || !schema) return;
    const prepared = prepareConfigSubmit({ schema, value: address });
    if (!prepared.ok) return;
    const created = await create.mutateAsync({
      teamId,
      strategyQualifiedId: typeId,
      name: name.trim(),
      address: prepared.config,
    });
    setCreatedId(created.id);
    editor.setExpanded("type", false);
    editor.setExpanded("destination", false);
    showCodeResult(created.code);
  };

  const sendNewCode = async () => {
    if (!channelId) return;
    showCodeResult(await sendCode.mutateAsync({ id: channelId }));
  };

  const confirmCode = async () => {
    if (!channelId || !challenge?.challengeId) return;
    const result = await confirm.mutateAsync({
      id: channelId,
      challengeId: challenge.challengeId,
      code: code.trim(),
    });
    if (!result.ok) {
      setCodeError(confirmFailureMessage(result));
      return;
    }
    setConfirmed(true);
    setChallenge(undefined);
    setCodeError(undefined);
    editor.setExpanded("verify", false);
    if (mode === "edit" && !draftDirty) {
      back();
      return;
    }
    editor.setExpanded("delivery", true);
    editor.jumpTo(editor.anchorOf("delivery"));
  };

  const saveChannel = async () => {
    if (!channelId) return;
    if (mode === "create") {
      if (scheduleChanged({ schedule })) await update.mutateAsync({ id: channelId, schedule });
      guard.markSaved();
      back();
      return;
    }
    if (!patch) return;
    const result = await update.mutateAsync(patch);
    if (result.code) {
      // A new address is unconfirmed: stay and walk the code step again.
      setSavedAddress(address);
      showCodeResult(result.code);
      return;
    }
    // Still unconfirmed: stay, so the next step (the code) is right there.
    if (!progress.verified) return;
    guard.markSaved();
    back();
  };

  /** Run one step; a failure that no toast explains lands in the form message. */
  const attempt = async (step: () => Promise<void>) => {
    setFormError(undefined);
    setAddressErrors({});
    try {
      await step();
    } catch (error) {
      const fieldErrors = schema
        ? configSaveErrors({ schema, error, fallback: "Saving the channel failed." }).fieldErrors
        : {};
      setAddressErrors(fieldErrors);
      // A refused address field is explained at the field.
      if (Object.keys(fieldErrors).length === 0) setFormError(userFacingErrorText({ error }));
    }
  };
  const steps = {
    create: addChannel,
    "send-code": sendNewCode,
    confirm: confirmCode,
    save: saveChannel,
  } as const satisfies Record<TeamChannelAction["kind"], () => Promise<void>>;
  const perform = () => attempt(steps[action.kind]);

  // --- Rendering -----------------------------------------------------------
  const typeLabel = strategy?.displayName;
  const destinationSummary = `${name.trim() || "Not set yet"}${typeLabel ? ` (${typeLabel})` : ""}`;
  const hintOf = (section: TeamChannelSectionId) =>
    sectionHint({ progress, section, destinationSummary });
  const sectionProps = ({
    id,
    summary,
  }: {
    id: TeamChannelSectionId;
    summary: string;
  }): SectionBase => {
    const base = editor.sectionProps(id);
    const hint = hintOf(id);
    return hint === undefined ? { ...base, summary } : lockedSection({ base, hint });
  };

  const pickType = (next: string) => {
    if (next === typeId || progress.created) return;
    const nextSchema = strategies.find((entry) => entry.qualifiedId === next)?.addressSchema;
    // Another type has other address fields: start its form fresh.
    const fresh = seedAddress(nextSchema, {});
    setTypeId(next);
    setSavedAddress(fresh);
    setAddress(fresh);
    editor.setExpanded("destination", true);
  };

  const verifySummary = progress.verified
    ? "Confirmed"
    : progress.codeSent
      ? "Waiting for the code"
      : "No code sent yet";

  return (
    <ConnectorSetupLayout
      title={mode === "create" ? createTitle : (channel?.name ?? "Edit team channel")}
      subtitle={
        mode === "create"
          ? "Send the team's alerts to a shared place: a chat channel, a webhook or a shared mailbox."
          : "Change where this channel goes, how often it delivers and whether it is on."
      }
      allowed={permitted}
      loading={false}
      setup={setup}
      type={{
        options: strategyOptions({ strategies, locked: progress.created }),
        value: typeId ?? null,
        onValueChange: pickType,
        ariaLabel: "Channel type",
        description: "Each type has its own destination in the next step.",
      }}
      form={{
        schema: NO_SCHEMA_SECTIONS,
        value: {},
        onValueChange: () => {},
        onDefaultsFilled: () => {},
        idPrefix: TEAM_CHANNEL_FIELD_PREFIX,
      }}
      {...(mode === "edit"
        ? {
            status: {
              enabled,
              onEnabledChange: setEnabled,
              label: "Deliver to this channel",
              disabled: !progress.verified,
              description: progress.verified
                ? "A channel that is off keeps its settings but receives nothing."
                : "Confirm the channel first. It receives nothing until then.",
            },
          }
        : {})}
      formError={formError}
      saveBar={{
        dirty: mode === "edit" ? draftDirty || action.kind !== "save" : dirty,
        pending: saving,
        createLabel: action.label,
        // A plain save says "Save changes"; only a save that leads on to a code
        // by mail, or to the confirmation, names its next step.
        ...(action.label === "Save" ? {} : { nextStepLabel: action.label }),
        summary: [saveSummary({ action, typeLabel, name })],
        ...(mode === "create" ? { detail: stepPosition({ progress }) } : {}),
        onSave: () => void perform(),
        onCancel: () => void leave(),
      }}
    >
      <EditorSection
        {...sectionProps({ id: "destination", summary: destinationSummary })}
        description="Where the alerts go."
      >
        {mode === "edit" && strategy && (
          <ConnectorTypePicker
            options={strategyOptions({ strategies, locked: true })}
            value={typeId ?? null}
            fixed
          />
        )}
        {strategy && (
          <TeamDestinationFields
            teamId={teamId}
            strategy={strategy}
            mode={mode}
            name={name}
            onNameChange={setName}
            address={address}
            onAddressChange={setAddress}
            onAddressDefaultsFilled={(fill) => {
              setAddress(fill);
              setSavedAddress(fill);
            }}
            keptSecrets={keptSecrets}
            fieldErrors={addressErrors}
          />
        )}
      </EditorSection>

      <EditorSection
        {...sectionProps({ id: "verify", summary: verifySummary })}
        description="Checkstack sends a 6-digit code to the destination. Type it here to prove that the team controls it. Until then the channel receives nothing."
      >
        <TeamVerifyFields
          channelName={name.trim()}
          verified={progress.verified}
          challenge={challenge}
          code={code}
          onCodeChange={setCode}
          codeError={codeError}
          resendAt={resendAt}
          busy={saving}
          onSend={() => void attempt(sendNewCode)}
          onConfirm={() => void attempt(confirmCode)}
        />
      </EditorSection>

      <EditorSection
        {...sectionProps({
          id: "delivery",
          summary: describeTeamSchedule(schedule),
        })}
        description="Instant, or one digest. Quiet hours hold non-critical alerts until they end."
      >
        <TeamScheduleFields schedule={schedule} onChange={setSchedule} />
        <p className="text-xs text-muted-foreground">
          What reaches this channel depends on what the team follows. Change that under Following on the
          team page.
        </p>
      </EditorSection>
    </ConnectorSetupLayout>
  );
}

