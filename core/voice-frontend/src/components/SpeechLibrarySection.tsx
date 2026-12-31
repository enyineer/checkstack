import type { ConnectionTestResult } from "@checkstack/common";
import React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleX,
  Download,
  Upload,
} from "lucide-react";
import { CHANGES_SAVED, countLabel, doneText, userFacingErrorText } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { SecretPicker, useSecretNames } from "@checkstack/secrets-frontend";
import { outboundProxySettingsPage } from "@checkstack/outbound-proxy-common";
import { secretsSettingsPage } from "@checkstack/secrets-common";
import { storageSettingsPage } from "@checkstack/storage-common";
import {
  filterEntriesByLanguage,
  filterVoicesByLanguage,
  groupVoicesByLanguage,
  languageOptions,
  languageName,
  LanguageTagSchema,
  variantOffering,
  baseLanguageName,
  languagesSummary,
  needsLicenseAcknowledgement,
  VoiceApi,
  voiceSettingsPage,
  type SpeechEnginePreference,
  type SpeechLibrary,
  type SpeechLibraryEntryStatus,
  type SpeechLibraryFile,
  type SpeechLibraryPod,
  type SpeechLibraryVariant,
  type SpeechLibraryVoice,
} from "@checkstack/voice-common";
import {
  ActionIcon,
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  CancelButton,
  Checkbox,
  Disclosure,
  FactList,
  Input,
  Label,
  LoadingSpinner,
  Panel,
  QueryErrorState,
  SettingsLink,
  SettingsSaveBar,
  RadioGroup,
  RadioGroupItem,
  Subheading,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  formatBytes,
  formatDate,
  formatNumber,
  useConfirm,
  FormGrid,
  FormRow,
  FormGridAction,
} from "@checkstack/ui";

import { useSpeechUpload } from "./speech-upload";
import { downloadSize } from "./speech-format";
import { LanguagePacks } from "./LanguagePacks";
import {
  languageSpeedHint,
  SpeedControl,
  useSpeedDraft,
} from "./SpeedControl";
import {
  SpeechPreviewButton,
  type PreviewOutcome,
} from "./SpeechPreviewButton";

const AUTOMATIC = "__automatic__";
const ANY_LANGUAGE = "__any__";

export const SETUP_LABEL: Record<
  SpeechLibraryEntryStatus["meta"]["setup"],
  string
> = {
  install: "Runs on your servers",
  "self-hosted": "Your own server",
  cloud: "Cloud service",
  "provider-native": "Comes with the phone provider",
};

export { downloadSize } from "./speech-format";

/** Memory or disk space given in megabytes. */
export function megabytes({ mb }: { mb: number }): string {
  return formatBytes(mb * 1024 * 1024);
}

/** What decides between two engines, first: language, how it sounds, size, where it runs. */
export function entryLead({
  entry,
}: {
  entry: SpeechLibraryEntryStatus;
}): string {
  const { meta } = entry;
  const size = downloadSize({ bytes: entry.downloadBytes });
  return [
    languagesSummary({ languages: meta.languages }),
    meta.quality,
    size === undefined ? undefined : `${size} download`,
    SETUP_LABEL[meta.setup],
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

/** Whether any server is still installing something (the page polls while true). */
export function anyInstalling({
  library,
}: {
  library: SpeechLibrary | undefined;
}): boolean {
  return (
    library?.entries.some((entry) =>
      entry.pods.some((pod) => pod.state === "installing"),
    ) ?? false
  );
}

/** A stored locale key ("de", "pt-BR") as a readable language name; a key that is no language stays as it is. */
export function localeLabel({ code }: { code: string }): string {
  const tag = code.replace("_", "-");
  return LanguageTagSchema.safeParse(tag).success
    ? languageName({ tag })
    : code;
}

/** The three groups of cards, in display order. */
export function groupEntries({
  library,
  language,
}: {
  library: SpeechLibrary;
  /** A base language (`en`) to keep only the entries that speak it; absent: all. */
  language?: string;
}) {
  const entries = filterEntriesByLanguage({
    entries: library.entries,
    language,
  })
    // The recommended voice leads its group.
    .toSorted(
      (a, b) =>
        Number(b.meta.id === library.recommendedVoiceId) -
        Number(a.meta.id === library.recommendedVoiceId),
    );
  return [
    {
      id: "tts",
      title: "Voices",
      entries: entries.filter((entry) => entry.meta.kind === "tts"),
    },
    {
      id: "stt",
      title: "Understanding spoken answers",
      entries: entries.filter((entry) => entry.meta.kind === "stt"),
    },
    {
      id: "both",
      title: "Voices that also understand spoken answers",
      entries: entries.filter((entry) => entry.meta.kind === "both"),
    },
  ].filter((group) => group.entries.length > 0);
}

export function PodLine({
  pod,
}: {
  pod: SpeechLibraryPod;
}): React.ReactElement {
  return (
    <li
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
      data-testid={`pod-${pod.label}`}
      data-state={pod.state}
    >
      <span className="min-w-0 [overflow-wrap:anywhere] font-medium">
        {pod.label}
        {pod.thisServer ? " (this server)" : ""}
      </span>
      {pod.meetsRequirements ? (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <CheckCircle2 className="size-3.5" aria-hidden /> Requirements met
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-destructive">
          <CircleX className="size-3.5" aria-hidden />{" "}
          {pod.requirementIssues.join(" ")}
        </span>
      )}
      <span aria-live="polite">
        {pod.state === "ready" && <Badge>Ready</Badge>}
        {pod.state === "not_installed" && (
          <Badge variant="outline">Not installed</Badge>
        )}
        {pod.state === "installing" && (
          <Badge variant="outline">
            Installing
            {pod.progress === undefined
              ? ""
              : ` ${Math.round(pod.progress * 100)}%`}
          </Badge>
        )}
        {pod.state === "failed" && <Badge variant="destructive">Failed</Badge>}
      </span>
      {pod.state === "failed" && pod.reason && (
        <span className="w-full break-words text-destructive">
          {pod.reason}
        </span>
      )}
    </li>
  );
}

function Facts({
  entry,
}: {
  entry: SpeechLibraryEntryStatus;
}): React.ReactElement {
  const { meta } = entry;
  const { requirements } = meta;
  const requirementText =
    meta.setup === "install"
      ? `${requirements.cpuCores} CPU core${requirements.cpuCores === 1 ? "" : "s"}${requirements.recommendedCpuCores !== undefined && requirements.recommendedCpuCores > requirements.cpuCores ? ` (${requirements.recommendedCpuCores} recommended)` : ""}, ${megabytes({ mb: requirements.ramMb })} RAM on each server that ${meta.kind === "stt" ? "listens" : meta.kind === "tts" ? "speaks" : "takes calls"}, ${megabytes({ mb: requirements.diskMb })} disk, ${requirements.gpu === "none" ? "no graphics card" : `graphics card ${requirements.gpu}`}, ${requirements.arches.join(" or ")}`
      : requirements.gpu === "none"
        ? "None on your servers"
        : `Graphics card ${requirements.gpu} on the speech server`;
  return (
    <FactList
      size="sm"
      labelWidth="8rem"
      facts={[
        { label: "Requirements", value: requirementText },
        entry.voices.length > 0 && {
          label: "Voices",
          value: entry.voices.map((voice) => voice.label).join(", "),
        },
        { label: "Cost", value: meta.cost },
        { label: "Privacy", value: meta.privacy },
        { label: "Speed", value: meta.latency },
        meta.pros.length > 0 && {
          label: "Strengths",
          value: <BulletList items={meta.pros} />,
        },
        meta.cons.length > 0 && {
          label: "Limitations",
          value: <BulletList items={meta.cons} />,
        },
        {
          label: "Licenses",
          value: (
            <BulletList
              items={meta.licenses.map(
                (license) =>
                  `${license.scope}: ${licenseKindText({ spdx: license.spdx })}`,
              )}
            />
          ),
        },
      ]}
    />
  );
}

/** A short list: one item per line instead of items joined with dashes. */
function BulletList({
  items,
}: {
  items: readonly string[];
}): React.ReactElement {
  return (
    <ul className="list-disc space-y-0.5 pl-4">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** A license by its name, and what it means for an administrator. */
export function licenseKindText({ spdx }: { spdx: string }): string {
  if (needsLicenseAcknowledgement({ licenses: [{ spdx, scope: "" }] }))
    return `${spdx} (has conditions: read the license notice)`;
  return `${spdx} (free to use)`;
}

/** Install button, with the license acknowledgement for an entry whose license has conditions. */
export function InstallControl({
  entry,
  variant,
  label = "Install",
  canManage,
  busy,
  onInstall,
}: {
  entry: SpeechLibraryEntryStatus;
  /** The variant about to be installed: one that uses a program with such a license needs the acknowledgement too. */
  variant?: SpeechLibraryVariant;
  label?: string;
  canManage: boolean;
  busy: boolean;
  onInstall: (args: { acknowledgeLicense: boolean }) => void;
}): React.ReactElement {
  const [confirming, setConfirming] = React.useState(false);
  const [accepted, setAccepted] = React.useState(false);
  const entryRestrictive = needsLicenseAcknowledgement({
    licenses: entry.meta.licenses,
  });
  const restrictive = entryRestrictive || Boolean(variant?.licenseNotice);
  const notice = [
    entryRestrictive ? entry.meta.licenseNotice : undefined,
    variant?.licenseNotice ?? undefined,
  ]
    .filter(Boolean)
    .join(" ");
  const checkboxId = `vc-license-${entry.meta.id}`;
  if (!confirming) {
    return (
      <Button
        disabled={!canManage || busy}
        onClick={() => {
          if (restrictive) setConfirming(true);
          else onInstall({ acknowledgeLicense: false });
        }}
      >
        <Download className="mr-1.5 h-4 w-4" aria-hidden />
        {label}
      </Button>
    );
  }
  return (
    <Panel surface="inset" className="w-full space-y-3">
      <Alert tone="warning">
        <AlertTitle>License notice</AlertTitle>
        <AlertDescription>{notice}</AlertDescription>
      </Alert>
      <div className="flex items-start gap-2">
        <Checkbox
          id={checkboxId}
          checked={accepted}
          onCheckedChange={setAccepted}
        />
        <Label htmlFor={checkboxId} className="text-sm leading-snug">
          I have read the license notice and accept these terms for installing{" "}
          {entry.meta.name}.
        </Label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={!accepted || busy}
          onClick={() => onInstall({ acknowledgeLicense: true })}
        >
          {label} {entry.meta.name}
        </Button>
        <CancelButton
          onClick={() => {
            setConfirming(false);
            setAccepted(false);
          }}
        />
      </div>
    </Panel>
  );
}

/** The phone provider an entry is tied to, by the name the provider gives itself (never its id). */
export function providerBadgeText({
  providerName,
}: {
  providerName: string | null;
}): string {
  return providerName === null
    ? "Only with one phone provider"
    : `Only with ${providerName}`;
}

/** Connection form of a self-hosted server or a cloud entry. */
export function ConnectionForm({
  entry,
  canManage,
  saving,
  onSave,
  onTest,
  testResult,
  testing,
  secretNames,
}: {
  entry: SpeechLibraryEntryStatus;
  /** The names of the stored secrets the API key can be picked from. */
  secretNames: readonly string[];
  canManage: boolean;
  saving: boolean;
  onSave: (args: {
    baseUrl: string;
    model: string;
    voice: string;
    apiKeySecretId: string | null;
  }) => void;
  onTest: (args: {
    baseUrl: string;
    model: string;
    voice: string;
    apiKeySecretId: string | null;
  }) => void;
  testResult: ConnectionTestResult | undefined;
  testing: boolean;
}): React.ReactElement {
  const cloud = entry.meta.setup === "cloud";
  const [baseUrl, setBaseUrl] = React.useState(entry.settings?.baseUrl ?? "");
  const [model, setModel] = React.useState(entry.settings?.model ?? "");
  const [voice, setVoice] = React.useState(entry.settings?.voice ?? "");
  const [secret, setSecret] = React.useState(
    entry.settings?.apiKeySecretId ?? "",
  );
  const id = (field: string) => `vc-${entry.meta.id}-${field}`;
  const values = {
    baseUrl: cloud ? (entry.connection?.fixedBaseUrl ?? "") : baseUrl.trim(),
    model: model.trim(),
    voice: voice.trim(),
    apiKeySecretId: secret.trim() === "" ? null : secret.trim(),
  };
  const valid = cloud || /^https?:\/\/\S+$/.test(values.baseUrl);
  const stored = {
    baseUrl: cloud ? (entry.connection?.fixedBaseUrl ?? "") : (entry.settings?.baseUrl ?? "").trim(),
    model: (entry.settings?.model ?? "").trim(),
    voice: (entry.settings?.voice ?? "").trim(),
    apiKeySecretId: (entry.settings?.apiKeySecretId ?? "").trim() || null,
  };
  const dirty =
    values.baseUrl !== stored.baseUrl ||
    values.model !== stored.model ||
    values.voice !== stored.voice ||
    values.apiKeySecretId !== stored.apiKeySecretId;
  const discard = () => {
    setBaseUrl(entry.settings?.baseUrl ?? "");
    setModel(entry.settings?.model ?? "");
    setVoice(entry.settings?.voice ?? "");
    setSecret(entry.settings?.apiKeySecretId ?? "");
  };
  return (
    <div className="w-full space-y-3">
      {!cloud && (
        <div className="space-y-1">
          <Label htmlFor={id("url")}>Server address</Label>
          <Input
            id={id("url")}
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="http://gpu-box:8000/v1"
            disabled={!canManage}
          />
        </div>
      )}
      <FormGrid>
        <FormRow label="Model" htmlFor={id("model")}>
          <Input
            id={id("model")}
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder={
              entry.connection?.placeholders.model ??
              entry.connection?.defaults.model
            }
            disabled={!canManage}
          />
        </FormRow>
        <FormRow label="Voice" htmlFor={id("voice")}>
          <Input
            id={id("voice")}
            value={voice}
            onChange={(event) => setVoice(event.target.value)}
            placeholder={
              entry.connection?.placeholders.voice ??
              entry.connection?.defaults.voice
            }
            disabled={!canManage}
          />
        </FormRow>
      </FormGrid>
      <div className="space-y-1">
        <Label htmlFor={id("secret")}>API key</Label>
        <SecretPicker
          id={id("secret")}
          variant="field"
          label="API key"
          secretNames={secretNames}
          value={secret === "" ? null : secret}
          placeholder={cloud ? "Choose a stored secret" : "No key"}
          onPick={setSecret}
          disabled={!canManage}
        />
        <p className="text-xs text-muted-foreground">
          Pick a secret from <SettingsLink page={secretsSettingsPage} />, or
          create one here. The key itself is never saved with the voice
          settings.
        </p>
      </div>
      <SettingsSaveBar
        dirty={dirty}
        pending={saving}
        allowUnchanged={entry.settings === undefined}
        blockedReason={
          canManage
            ? valid
              ? undefined
              : "Enter a server address that starts with http:// or https://."
            : "You may not change the speech settings."
        }
        onSave={() => onSave(values)}
        onDiscard={discard}
      >
        <Button
          variant="secondary"
          disabled={!canManage || testing || !valid}
          onClick={() => onTest(values)}
        >
          {testing ? "Testing..." : "Test"}
        </Button>
      </SettingsSaveBar>
      {testResult && (
        <Alert tone={testResult.ok ? "success" : "danger"} aria-live="polite">
          <AlertTitle>
            {testResult.ok ? "The server works" : "The test failed"}
          </AlertTitle>
          <AlertDescription className="break-words">
            {testResult.message}
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** Which alternative of an entry (a whisper model) is picked: the installed one, else the recommended one. */
export function defaultVariantChoice({
  entry,
}: {
  entry: SpeechLibraryEntryStatus;
}): string | undefined {
  return (
    entry.variants.find((variant) => variant.selected)?.id ??
    entry.variants.find((variant) => variant.recommended)?.id ??
    entry.variants[0]?.id
  );
}

/** The alternatives of an entry, as a radio list (the whisper models). */
export function VariantPicker({
  entry,
  choice,
  onChoose,
  disabled,
}: {
  entry: SpeechLibraryEntryStatus;
  choice: string | undefined;
  onChoose: (variantId: string) => void;
  disabled: boolean;
}): React.ReactElement {
  return (
    <fieldset
      className="space-y-2"
      disabled={disabled}
      data-testid={`variants-${entry.meta.id}`}
    >
      <legend className="mb-1 text-sm font-medium">
        {entry.meta.kind === "stt" ? "Speech model" : "Languages and voices"}
      </legend>
      <p className="text-xs text-muted-foreground">
        Pick one. Every server downloads its own copy.
      </p>
      <Panel surface="inset" padding="none">
        <RadioGroup
          ariaLabel={
            entry.meta.kind === "stt" ? "Speech model" : "Languages and voices"
          }
          value={choice ?? null}
          onValueChange={onChoose}
          disabled={disabled}
          className="gap-0 divide-y divide-border"
        >
          {entry.variants.map((variant) => (
            <div key={variant.id} className="flex flex-wrap items-start gap-3 p-3">
              <RadioGroupItem
                id={`vc-variant-${entry.meta.id}-${variant.id}`}
                value={variant.id}
                className="min-w-0 flex-1 text-sm"
                label={
                  <>
                    <span className="font-medium">{variant.label}</span>
                    {downloadSize({ bytes: variant.sizeBytes }) !== undefined &&
                      ` (${downloadSize({ bytes: variant.sizeBytes })})`}
                    {variant.recommended && (
                      <Badge variant="outline" className="ml-2">
                        Recommended for this server
                      </Badge>
                    )}
                  </>
                }
                description={
                  <>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {variant.description}
                    </span>
                    {variant.languages && (
                      <span
                        className="mt-0.5 block break-words text-xs"
                        data-testid={`variant-languages-${variant.id}`}
                      >
                        Languages:{" "}
                        {languagesSummary({ languages: variant.languages })}
                      </span>
                    )}
                    {variant.notice && (
                      <span
                        className="mt-0.5 block break-words text-xs text-warning"
                        data-testid={`variant-notice-${variant.id}`}
                      >
                        {variant.notice}
                      </span>
                    )}
                    {variant.requires.length > 0 && (
                      <span className="mt-0.5 block break-words text-xs text-muted-foreground">
                        Also installs: {variant.requires.join(", ")}
                      </span>
                    )}
                  </>
                }
              />
              {variant.selected && <Badge>In use</Badge>}
            </div>
          ))}
        </RadioGroup>
      </Panel>
    </fieldset>
  );
}

/**
 * One voice to choose and hear. The voice in use also has its speed (of an
 * engine that can change it); Preview speaks at the speed chosen there.
 */
function VoiceRow({
  entry,
  voice,
  disabled,
  ready,
  onSetSpeed,
  onPreview,
}: {
  entry: SpeechLibraryEntryStatus;
  voice: SpeechLibraryVoice;
  disabled: boolean;
  ready: boolean;
  onSetSpeed: LibraryHandlers["onSetSpeed"];
  onPreview: LibraryHandlers["onPreview"];
}): React.ReactElement {
  const entryId = entry.meta.id;
  const { speed, dirty, setSpeed } = useSpeedDraft({ saved: voice.speed });
  const adjustable = voice.selected ? entry.speedRange : null;
  return (
    <div className="space-y-2 p-3">
      <div className="flex flex-wrap items-start gap-3">
        <RadioGroupItem
          id={`vc-voice-${entryId}-${voice.id}`}
          value={voice.id}
          className="min-w-0 flex-1 text-sm"
          label={
            <>
              <span className="font-medium">{voice.label}</span>
              {voice.selected && <Badge className="ml-2">In use</Badge>}
            </>
          }
          description={
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {voice.description}
            </span>
          }
        />
        <SpeechPreviewButton
          size="sm"
          label="Preview"
          testId={`preview-${entryId}-${voice.id}`}
          disabled={disabled || !ready}
          onPreview={() =>
            onPreview({
              entryId,
              voiceId: voice.id,
              ...(adjustable && dirty ? { speed } : {}),
            })
          }
        />
      </div>
      {adjustable && (
        <SpeedControl
          id={`speed-${entryId}`}
          range={adjustable}
          speed={speed}
          dirty={dirty}
          disabled={disabled}
          onChange={setSpeed}
          onSave={() => onSetSpeed({ entryId, voiceId: voice.id, speed })}
        />
      )}
    </div>
  );
}

/** The speed of an engine with one voice, and a preview that speaks at it. */
function EngineSpeed({
  entry,
  range,
  disabled,
  ready,
  onSetSpeed,
  onPreview,
}: {
  entry: SpeechLibraryEntryStatus;
  range: NonNullable<SpeechLibraryEntryStatus["speedRange"]>;
  disabled: boolean;
  ready: boolean;
  onSetSpeed: LibraryHandlers["onSetSpeed"];
  onPreview: LibraryHandlers["onPreview"];
}): React.ReactElement {
  const entryId = entry.meta.id;
  const { speed, dirty, setSpeed } = useSpeedDraft({
    saved: entry.speed,
    byLanguage: entry.speedByLanguage,
  });
  return (
    <div className="space-y-2">
      <SpeedControl
        id={`speed-${entryId}`}
        range={range}
        speed={speed}
        dirty={dirty}
        disabled={disabled}
        hint={languageSpeedHint(entry.speedByLanguage)}
        onChange={setSpeed}
        onSave={() => onSetSpeed({ entryId, speed })}
      />
      <SpeechPreviewButton
        testId={`preview-${entryId}`}
        disabled={disabled || !ready}
        onPreview={() =>
          onPreview({ entryId, ...(dirty ? { speed } : {}) })
        }
      />
    </div>
  );
}

/**
 * The voices of a model (Kokoro, Kitten): all are installed with it, so
 * switching downloads nothing. Each can be heard before it is chosen.
 */
export function VoicePicker({
  entry,
  disabled,
  language,
  onChoose,
  onSetSpeed,
  onPreview,
}: {
  entry: SpeechLibraryEntryStatus;
  disabled: boolean;
  /** The language filter of the library (a base language): other voices are hidden, the one in use stays. */
  language?: string;
  onChoose: (voiceId: string) => void;
  onSetSpeed: LibraryHandlers["onSetSpeed"];
  onPreview: LibraryHandlers["onPreview"];
}): React.ReactElement {
  const ready = entry.pods.some((pod) => pod.state === "ready");
  const groups = groupVoicesByLanguage({
    voices: filterVoicesByLanguage({ voices: entry.voices, language }),
  });
  // A model that speaks one language needs no headings.
  const showHeadings = groups.length > 1;
  return (
    <fieldset className="space-y-2" data-testid={`voices-${entry.meta.id}`}>
      <legend className="mb-1 text-sm font-medium">Voice</legend>
      <p className="text-xs text-muted-foreground">
        Calls speak with the chosen voice. Preview speaks a sample sentence, as
        somebody hears it on the phone.
      </p>
      <RadioGroup
        ariaLabel="Voice"
        value={entry.voices.find((voice) => voice.selected)?.id ?? null}
        onValueChange={onChoose}
        disabled={disabled}
        className="gap-2"
      >
        {groups.map((group) => (
          <div
            key={group.language ?? "other"}
            role="group"
            aria-label={group.name}
            data-testid={`voice-group-${entry.meta.id}-${group.language ?? "other"}`}
          >
            {showHeadings && (
              <Subheading headingLevel={4} variant="label" className="mb-1">
                {group.name}
              </Subheading>
            )}
            <Panel surface="inset" padding="none" className="divide-y divide-border">
              {group.voices.map((voice) => (
                <VoiceRow
                  key={voice.id}
                  entry={entry}
                  voice={voice}
                  disabled={disabled}
                  ready={ready}
                  onSetSpeed={onSetSpeed}
                  onPreview={onPreview}
                />
              ))}
            </Panel>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  );
}

const shortSha = (sha256: string) => `${sha256.slice(0, 12)}...`;

/**
 * "Install without internet access": the files of the entry (address,
 * checksum, size, exactly as the offline bundle lists them) with an upload
 * control each. A file goes to the shared storage, which verifies it; every
 * server then installs from there.
 */
export function UploadFiles({
  entry,
  storage,
  canManage,
  onUpload,
}: {
  entry: SpeechLibraryEntryStatus;
  storage: SpeechLibrary["storage"];
  canManage: boolean;
  onUpload: LibraryHandlers["onUpload"];
}): React.ReactElement {
  const [busy, setBusy] = React.useState<string | undefined>();
  const [messages, setMessages] = React.useState<
    Record<string, { ok: boolean; text: string } | undefined>
  >({});
  const ready = storage.state === "ready";
  return (
    <Panel surface="inset" data-testid={`upload-${entry.meta.id}`}>
      <Disclosure
        label={
          <>
            <Upload className="size-4" aria-hidden /> Install without internet
            access
          </>
        }
        keepMounted
      >
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">
          Download each file on a computer that has internet access (the
          corporate network guide shows how to fetch them all at once), then
          upload it here. Checkstack checks that it is the right file. Every
          server then installs from your storage, without the internet.
        </p>
        {!ready && (
          <Alert tone="warning" data-testid="upload-needs-storage">
            <AlertTitle>Uploading needs a place for large files</AlertTitle>
            <AlertDescription>
              Set up an S3-compatible bucket or a shared folder under{" "}
              <SettingsLink page={storageSettingsPage} /> first.{" "}
              {storage.message ?? ""}
            </AlertDescription>
          </Alert>
        )}
        <ul className="space-y-3">
          {entry.files.map((file) => {
            const inputId = `vc-upload-${entry.meta.id}-${file.sha256.slice(0, 12)}`;
            const message = messages[file.sha256];
            return (
              <li
                key={file.sha256}
                className="space-y-1 text-xs"
                data-testid={`file-${file.sha256.slice(0, 12)}`}
                data-uploaded={file.uploaded}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words font-medium">
                    {file.label}
                  </span>
                  <span className="text-muted-foreground">
                    {downloadSize({ bytes: file.size })}
                  </span>
                  {file.uploaded ? (
                    <Badge>Uploaded</Badge>
                  ) : (
                    <Badge variant="outline">Not uploaded</Badge>
                  )}
                </div>
                <p className="[overflow-wrap:anywhere] text-muted-foreground">
                  {file.url} (SHA-256{" "}
                  <span title={file.sha256}>{shortSha(file.sha256)}</span>)
                </p>
                <div className="space-y-1">
                  <Label htmlFor={inputId} className="sr-only">
                    Upload {file.label}
                  </Label>
                  <Input
                    id={inputId}
                    type="file"
                    disabled={!canManage || !ready || busy !== undefined}
                    onChange={(event) => {
                      const data = event.target.files?.[0];
                      event.target.value = "";
                      if (!data) return;
                      if (data.size !== file.size) {
                        setMessages((previous) => ({
                          ...previous,
                          [file.sha256]: {
                            ok: false,
                            text: `This is not the right file: it has ${countLabel({ count: data.size, singular: "byte" })}, not ${formatNumber(file.size)}. It was not uploaded.`,
                          },
                        }));
                        return;
                      }
                      setBusy(file.sha256);
                      setMessages((previous) => ({
                        ...previous,
                        [file.sha256]: undefined,
                      }));
                      void onUpload({ entryId: entry.meta.id, file, data })
                        .then((result) =>
                          setMessages((previous) => ({
                            ...previous,
                            [file.sha256]: result.ok
                              ? { ok: true, text: "Uploaded and verified." }
                              : { ok: false, text: result.message },
                          })),
                        )
                        .finally(() => setBusy(undefined));
                    }}
                  />
                  {busy === file.sha256 && (
                    <p className="text-muted-foreground" aria-live="polite">
                      Uploading and verifying...
                    </p>
                  )}
                  {message && (
                    <p
                      className={
                        message.ok
                          ? "text-muted-foreground"
                          : "break-words text-destructive"
                      }
                      role={message.ok ? "status" : "alert"}
                    >
                      {message.text}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      </Disclosure>
    </Panel>
  );
}

export interface LibraryHandlers {
  canManage: boolean;
  busy: boolean;
  onInstall: (args: {
    entryId: string;
    acknowledgeLicense: boolean;
    variantId?: string;
    /** An entry with language packs: the ones to add. */
    packIds?: string[];
  }) => void;
  /** Upload one pinned file (an install without internet access). Resolves with a message when it was refused. */
  onUpload: (args: {
    entryId: string;
    file: SpeechLibraryFile;
    data: File;
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  /** With `packIds`: remove only those language packs. */
  onUninstall: (args: { entryId: string; packIds?: string[] }) => void;
  /** Choose the voice a model speaks with. */
  onChooseVoice: (args: { entryId: string; voiceId: string }) => void;
  /** Speak the sample sentence with a voice on the server; resolves with the audio. */
  onPreview: (args: {
    entryId: string;
    voiceId?: string;
    text?: string;
    /** A speed to try before it is saved. */
    speed?: number;
  }) => Promise<PreviewOutcome>;
  /** Save how fast a voice speaks. */
  onSetSpeed: (args: {
    entryId: string;
    voiceId?: string;
    speed: number;
  }) => void;
  onSave: (args: {
    entryId: string;
    baseUrl: string;
    model: string;
    voice: string;
    apiKeySecretId: string | null;
  }) => void;
  onTest: (args: {
    entryId: string;
    baseUrl: string;
    model: string;
    voice: string;
    apiKeySecretId: string | null;
  }) => void;
  /** The stored secrets the API key of a connection can be picked from. */
  secretNames: readonly string[];
  testResults: Record<string, ConnectionTestResult | undefined>;
  testing: string | undefined;
}

export function EntryCard({
  entry,
  handlers,
  storage,
  isRecommended = false,
  language,
}: {
  entry: SpeechLibraryEntryStatus;
  handlers: LibraryHandlers;
  storage: SpeechLibrary["storage"];
  /** The library's language filter, applied to the voice list. */
  language?: string;
  /** The voice the "Install a voice" step offers. */
  isRecommended?: boolean;
}): React.ReactElement {
  const { meta } = entry;
  const remote = meta.setup === "self-hosted" || meta.setup === "cloud";
  const local = meta.setup === "install";
  const failing = entry.pods.some((pod) => pod.state === "failed");
  const installing = entry.pods.some((pod) => pod.state === "installing");
  const [picked, setPicked] = React.useState<string | undefined>();
  // With a language filter, the variant that offers the language is the one to pick.
  const offering = variantOffering({ entry, language });
  const choice = picked ?? offering?.id ?? defaultVariantChoice({ entry });
  const chosenVariant = entry.variants.find((variant) => variant.id === choice);
  const selectedVariant = entry.variants.find((variant) => variant.selected);
  const switching =
    entry.installed &&
    entry.variants.length > 0 &&
    choice !== selectedVariant?.id;
  // Servers that only say "not installed" are detail; anything else is news.
  const serversMatter =
    entry.installed ||
    entry.pods.some(
      (pod) => pod.state !== "not_installed" || !pod.meetsRequirements,
    );
  const servers = local && entry.pods.length > 0 && (
    <div className="space-y-1">
      <p className="text-xs font-medium">Your servers</p>
      <ul className="space-y-1.5">
        {entry.pods.map((pod) => (
          <PodLine key={`${pod.label}-${pod.thisServer}`} pod={pod} />
        ))}
      </ul>
    </div>
  );
  const variantPicker = (
    <VariantPicker
      entry={entry}
      choice={choice}
      onChoose={setPicked}
      disabled={!handlers.canManage || handlers.busy}
    />
  );
  return (
    <Panel
      as="article"
      padding="lg"
      className="space-y-3"
      aria-labelledby={`vc-card-${meta.id}`}
      data-testid={`entry-${meta.id}`}
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Subheading id={`vc-card-${meta.id}`} headingLevel={4} className="text-base [overflow-wrap:anywhere]">
            {meta.name}
          </Subheading>
          {isRecommended && (
            <Badge data-testid={`recommended-${meta.id}`}>Recommended</Badge>
          )}
          {entry.installed && (
            <Badge variant="outline">{local ? "Installed" : "Connected"}</Badge>
          )}
          {meta.onlyWithProvider && (
            <Badge variant="outline">
              {providerBadgeText({ providerName: entry.onlyWithProviderName })}
            </Badge>
          )}
        </div>
        <p
          className="text-sm font-medium [overflow-wrap:anywhere]"
          data-testid={`lead-${meta.id}`}
        >
          {entryLead({ entry })}
        </p>
      </header>
      <p className="text-sm text-muted-foreground">{meta.summary}</p>
      {offering && language && (
        <p
          className="text-sm font-medium"
          data-testid={`variant-offers-${meta.id}`}
        >
          {baseLanguageName({ tag: language })} comes with the choice &quot;
          {offering.label}&quot;.
        </p>
      )}
      {serversMatter && servers}
      {local && entry.engineProblem && (
        <Alert tone="danger" data-testid={`engine-problem-${meta.id}`}>
          <AlertTitle>A program is missing on this server</AlertTitle>
          <AlertDescription>{entry.engineProblem}</AlertDescription>
        </Alert>
      )}
      {local &&
        entry.variants.length > 0 &&
        (entry.installed ? (
          <Disclosure
            label={meta.kind === "stt" ? "Change the speech model" : "Change the languages"}
            summary={selectedVariant?.label}
            keepMounted
          >
            <div className="mt-2">{variantPicker}</div>
          </Disclosure>
        ) : (
          variantPicker
        ))}
      {local && entry.packs.length > 0 && (
        <LanguagePacks
          entry={entry}
          canManage={handlers.canManage}
          busy={handlers.busy}
          onAdd={({ packIds, acknowledgeLicense }) =>
            handlers.onInstall({
              entryId: meta.id,
              acknowledgeLicense,
              packIds,
            })
          }
          onRemove={({ pack }) =>
            handlers.onUninstall({ entryId: meta.id, packIds: [pack.id] })
          }
        />
      )}
      {local && (
        <div className="flex flex-wrap items-center gap-2">
          {!entry.installed && entry.packs.length === 0 && (
            <InstallControl
              entry={entry}
              variant={chosenVariant}
              canManage={handlers.canManage}
              busy={handlers.busy}
              onInstall={({ acknowledgeLicense }) =>
                handlers.onInstall({
                  entryId: meta.id,
                  acknowledgeLicense,
                  ...(choice === undefined ? {} : { variantId: choice }),
                })
              }
            />
          )}
          {switching && (
            <InstallControl
              entry={entry}
              variant={chosenVariant}
              label={meta.kind === "stt" ? "Switch model" : "Switch to this"}
              canManage={handlers.canManage}
              busy={handlers.busy}
              onInstall={({ acknowledgeLicense }) =>
                handlers.onInstall({
                  entryId: meta.id,
                  acknowledgeLicense,
                  variantId: choice,
                })
              }
            />
          )}
          {entry.installed &&
            entry.voices.length === 0 &&
            !entry.speedRange &&
            meta.kind !== "stt" && (
              <SpeechPreviewButton
                testId={`preview-${meta.id}`}
                disabled={!entry.pods.some((pod) => pod.state === "ready")}
                onPreview={() => handlers.onPreview({ entryId: meta.id })}
              />
            )}
          {entry.installed && (
            <Button
              variant="secondary"
              disabled={!handlers.canManage || handlers.busy}
              onClick={() => handlers.onUninstall({ entryId: meta.id })}
            >
              <ActionIcon kind="uninstall" />
              Uninstall
            </Button>
          )}
          {failing && !installing && (
            <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <AlertTriangle
                className="size-3.5 text-destructive"
                aria-hidden
              />{" "}
              Checkstack tries again every minute.
            </p>
          )}
        </div>
      )}
      {local && entry.installed && entry.voices.length > 0 && (
        <VoicePicker
          entry={entry}
          disabled={!handlers.canManage || handlers.busy}
          language={language}
          onChoose={(voiceId) =>
            handlers.onChooseVoice({ entryId: meta.id, voiceId })
          }
          onSetSpeed={handlers.onSetSpeed}
          onPreview={handlers.onPreview}
        />
      )}
      {entry.speedRange &&
        entry.voices.length === 0 &&
        (local ? entry.installed : remote && entry.configured) && (
          <EngineSpeed
            entry={entry}
            range={entry.speedRange}
            disabled={!handlers.canManage || handlers.busy}
            ready={!local || entry.pods.some((pod) => pod.state === "ready")}
            onSetSpeed={handlers.onSetSpeed}
            onPreview={handlers.onPreview}
          />
        )}
      {remote && (
        <Disclosure
          label={entry.configured ? "Connection" : "Set up the connection"}
          defaultOpen={entry.configured}
          data-testid={`connection-${meta.id}`}
        >
          <div className="mt-2 space-y-3">
            <ConnectionForm
              key={`${meta.id}-${entry.installedAt ?? "new"}`}
              entry={entry}
              canManage={handlers.canManage}
              secretNames={handlers.secretNames}
              saving={handlers.busy}
              testing={handlers.testing === meta.id}
              testResult={handlers.testResults[meta.id]}
              onSave={(values) =>
                handlers.onSave({ entryId: meta.id, ...values })
              }
              onTest={(values) =>
                handlers.onTest({ entryId: meta.id, ...values })
              }
            />
            {entry.configured && (
              <Button
                variant="ghost"
                disabled={!handlers.canManage || handlers.busy}
                onClick={() => handlers.onUninstall({ entryId: meta.id })}
              >
                Delete connection
              </Button>
            )}
          </div>
        </Disclosure>
      )}
      {meta.setup === "provider-native" && (
        <p className="text-sm text-muted-foreground">
          Nothing to install. Choose{" "}
          {entry.onlyWithProviderName ?? "that phone provider"} under{" "}
          <SettingsLink page={voiceSettingsPage} section="provider" /> and calls
          use its voices.
        </p>
      )}
      <Disclosure
        label="Details"
        data-testid={`details-${meta.id}`}
        keepMounted
      >
        <div className="mt-2 space-y-3">
          <Facts entry={entry} />
          {!serversMatter && servers}
          {entry.licenseAcknowledgedAt && (
            <p
              className="text-xs text-muted-foreground"
              data-testid={`ack-${meta.id}`}
            >
              License accepted on {formatDate(entry.licenseAcknowledgedAt)}.
            </p>
          )}
          {local && entry.files.length > 0 && (
            <UploadFiles
              entry={entry}
              storage={storage}
              canManage={handlers.canManage}
              onUpload={handlers.onUpload}
            />
          )}
        </div>
      </Disclosure>
    </Panel>
  );
}

const DEFAULT_TEXT = {
  tts: {
    label: "Default voice",
    automatic: "Automatic (the best installed voice)",
    perLanguage: "Use another voice for one language",
    engine: "Voice",
  },
  stt: {
    label: "Default for spoken answers",
    automatic: "Automatic (the best one installed)",
    perLanguage: "Use another one for one language",
    engine: "Speech recognition",
  },
} as const;

/** The installed or connected engines a default can be chosen from. */
function usableEntries({
  library,
  kind,
}: {
  library: SpeechLibrary;
  kind: "tts" | "stt";
}): SpeechLibraryEntryStatus[] {
  return library.entries.filter(
    (entry) =>
      entry.installed &&
      (entry.meta.kind === kind || entry.meta.kind === "both") &&
      entry.meta.setup !== "provider-native",
  );
}

/** Nothing installed and nothing chosen: there is no default to show. */
function hasDefaultChoice({
  library,
  kind,
}: {
  library: SpeechLibrary;
  kind: "tts" | "stt";
}): boolean {
  const { default: chosen, byLocale } = library.preferences[kind];
  return (
    chosen !== null ||
    Object.keys(byLocale).length > 0 ||
    usableEntries({ library, kind }).length > 0
  );
}

function DefaultPicker({
  kind,
  library,
  value,
  onChange,
  canManage,
}: {
  kind: "tts" | "stt";
  library: SpeechLibrary;
  value: SpeechEnginePreference;
  onChange: (next: SpeechEnginePreference) => void;
  canManage: boolean;
}): React.ReactElement {
  const usable = usableEntries({ library, kind });
  const languages = languageOptions({
    sources: library.entries.map((entry) => ({
      languages: entry.meta.languages,
      voices: entry.voices,
      variants: entry.variants,
    })),
  });
  const [locale, setLocale] = React.useState("");
  const [localeEntry, setLocaleEntry] = React.useState(
    usable[0]?.meta.id ?? AUTOMATIC,
  );
  const idBase = `vc-default-${kind}`;
  const text = DEFAULT_TEXT[kind];
  const localeEntries = Object.entries(value.byLocale);
  return (
    <div className="space-y-2">
      <Label id={`${idBase}-label`}>{text.label}</Label>
      <Select
        value={value.default ?? AUTOMATIC}
        onValueChange={(next) =>
          onChange({ ...value, default: next === AUTOMATIC ? null : next })
        }
        disabled={!canManage}
      >
        <SelectTrigger
          aria-labelledby={`${idBase}-label`}
          data-testid={`${idBase}-select`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTOMATIC}>
            {text.automatic}
          </SelectItem>
          {usable.map((entry) => (
            <SelectItem key={entry.meta.id} value={entry.meta.id}>
              {entry.meta.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {localeEntries.length > 0 && (
        <ul className="space-y-1 text-xs">
          {localeEntries.map(([code, entryId]) => (
            <li key={code} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{localeLabel({ code })}</span>
              <span className="min-w-0 break-words">
                {library.entries.find((entry) => entry.meta.id === entryId)
                  ?.meta.name ?? "Unknown speech engine"}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={!canManage}
                onClick={() =>
                  onChange({
                    ...value,
                    byLocale: Object.fromEntries(
                      Object.entries(value.byLocale).filter(
                        ([key]) => key !== code,
                      ),
                    ),
                  })
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {canManage && usable.length > 0 && (
        <Disclosure label={text.perLanguage}>
        <FormGrid columns={3} className="mt-2">
          <FormRow label="Language" labelId={`${idBase}-locale-label`}>
            <Select value={locale} onValueChange={setLocale}>
              <SelectTrigger
                aria-labelledby={`${idBase}-locale-label`}
                data-testid={`${idBase}-locale`}
              >
                <SelectValue placeholder="Choose a language" />
              </SelectTrigger>
              <SelectContent>
                {languages.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
          <FormRow label={text.engine} labelId={`${idBase}-locale-engine-label`}>
            <Select value={localeEntry} onValueChange={setLocaleEntry}>
              <SelectTrigger aria-labelledby={`${idBase}-locale-engine-label`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {usable.map((entry) => (
                  <SelectItem key={entry.meta.id} value={entry.meta.id}>
                    {entry.meta.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormRow>
          <FormGridAction>
            <Button
              variant="secondary"
              disabled={locale === "" || localeEntry === AUTOMATIC}
              onClick={() => {
                onChange({
                  ...value,
                  byLocale: { ...value.byLocale, [locale.trim()]: localeEntry },
                });
                setLocale("");
              }}
            >
              Use for this language
            </Button>
          </FormGridAction>
        </FormGrid>
        </Disclosure>
      )}
    </div>
  );
}

/** The whole library: storage state, defaults and the card groups. */
export function SpeechLibraryView({
  library,
  handlers,
  onDefaults,
}: {
  library: SpeechLibrary;
  handlers: LibraryHandlers;
  onDefaults: (next: {
    tts?: SpeechEnginePreference;
    stt?: SpeechEnginePreference;
  }) => void;
}): React.ReactElement {
  const [language, setLanguage] = React.useState(ANY_LANGUAGE);
  const options = languageOptions({
    sources: library.entries.map((entry) => ({
      languages: entry.meta.languages,
      voices: entry.voices,
      variants: entry.variants,
    })),
  });
  // A language the library no longer offers must not hide everything.
  const active =
    language !== ANY_LANGUAGE &&
    options.some((option) => option.value === language)
      ? language
      : undefined;
  const groups = groupEntries({ library, language: active });
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Install a voice once and every server downloads it by itself. Behind a
        proxy or a firewall? Set it up under{" "}
        <SettingsLink page={outboundProxySettingsPage} />.
      </p>
      {library.storage.state === "unconfigured" && (
        <Alert tone="info" data-testid="storage-note">
          <AlertTitle>Every server downloads its own copy</AlertTitle>
          <AlertDescription>
            Set up storage for large files under{" "}
            <SettingsLink page={storageSettingsPage} />, and each file is
            downloaded once and shared.
          </AlertDescription>
        </Alert>
      )}
      {library.storage.state === "unavailable" && (
        <Alert tone="danger">
          <AlertTitle>Storage is unavailable</AlertTitle>
          <AlertDescription>{library.storage.message}</AlertDescription>
        </Alert>
      )}
      {(["tts", "stt"] as const).some((kind) =>
        hasDefaultChoice({ library, kind }),
      ) && (
        <section aria-label="Defaults" className="grid gap-4 sm:grid-cols-2">
          {(["tts", "stt"] as const)
            .filter((kind) => hasDefaultChoice({ library, kind }))
            .map((kind) => (
              <DefaultPicker
                key={kind}
                kind={kind}
                library={library}
                value={library.preferences[kind]}
                canManage={handlers.canManage}
                onChange={(next) => onDefaults({ [kind]: next })}
              />
            ))}
        </section>
      )}
      {options.length > 1 && (
        <div className="max-w-xs space-y-1">
          <Label id="vc-language-filter-label">Language</Label>
          <Select value={active ?? ANY_LANGUAGE} onValueChange={setLanguage}>
            <SelectTrigger
              aria-labelledby="vc-language-filter-label"
              data-testid="language-filter"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY_LANGUAGE}>Any language</SelectItem>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {active !== undefined && groups.length === 0 && (
        <p
          className="text-sm text-muted-foreground"
          data-testid="language-empty"
        >
          Nothing here speaks this language yet.
        </p>
      )}
      {groups.map((group) => (
        <section
          key={group.id}
          aria-labelledby={`vc-group-${group.id}`}
          className="space-y-3"
        >
          <Subheading id={`vc-group-${group.id}`}>{group.title}</Subheading>
          <div className="space-y-3">
            {group.entries.map((entry) => (
              <EntryCard
                key={entry.meta.id}
                entry={entry}
                handlers={handlers}
                storage={library.storage}
                isRecommended={entry.meta.id === library.recommendedVoiceId}
                language={active}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Settings section "Voices": the speech engines calls speak and listen with. */
export function SpeechLibrarySection(): React.ReactElement {
  const client = usePluginClient(VoiceApi);
  const confirm = useConfirm();
  const status = client.getSpeechLibrary.useGatedQuery(
    {},
    {
      gcTime: 0,
      keepOnError: true,
      refetchInterval: (library) => (anyInstalling({ library }) ? 2000 : 15_000),
    },
  );
  const install = client.installSpeechEntry.useGatedMutation({
    toast: { ok: "Install started on every server.", fail: "Could not install" },
  });
  const chooseVoice = client.setSpeechVoice.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not change the voice" },
  });
  const chooseSpeed = client.setSpeechSpeed.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not change the speed" },
  });
  const preview = client.previewSpeech.useGatedMutation({});
  const uninstall = client.uninstallSpeechEntry.useGatedMutation({
    toast: { ok: doneText({ thing: "Speech engine", done: "removed" }), fail: "Could not remove the speech engine" },
  });
  const configure = client.configureSpeechServer.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the connection" },
  });
  const defaults = client.setSpeechDefaults.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the defaults" },
  });
  const test = client.testSpeechServer.useGatedMutation({});
  const upload = useSpeechUpload();
  const { secretNames } = useSecretNames();
  const [testResults, setTestResults] = React.useState<
    Record<string, ConnectionTestResult | undefined>
  >({});
  const [testing, setTesting] = React.useState<string | undefined>();

  if (status.state === "loading") return <LoadingSpinner />;
  if (status.state === "error") {
    return (
      <QueryErrorState
        error={status.error}
        resource="the voices"
        onRetry={() => void status.refetch()}
      />
    );
  }
  if (status.state === "denied") {
    return (
      <p className="text-sm text-muted-foreground">
        You may not manage the voices.
      </p>
    );
  }
  if (status.state !== "ready") return <LoadingSpinner />;
  const busy =
    install.isPending ||
    uninstall.isPending ||
    configure.isPending ||
    defaults.isPending;
  return (
    <SpeechLibraryView
      library={status.data}
      onDefaults={(next) => defaults.mutate(next)}
      handlers={{
        canManage: install.allowed,
        busy,
        secretNames,
        testResults,
        testing,
        onInstall: ({ entryId, acknowledgeLicense, variantId, packIds }) =>
          install.mutate({
            entryId,
            acknowledgeLicense,
            ...(variantId === undefined ? {} : { variantId }),
            ...(packIds === undefined ? {} : { packIds }),
          }),
        onChooseVoice: ({ entryId, voiceId }) =>
          chooseVoice.mutate({ entryId, voiceId }),
        onSetSpeed: (input) => chooseSpeed.mutate(input),
        onPreview: async (input) => {
          try {
            return {
              ok: true as const,
              result: await preview.mutateAsync(input),
            };
          } catch (error) {
            return { ok: false as const, message: userFacingErrorText({ error, fallback: "The voice could not be played." }) };
          }
        },
        onUpload: async ({ entryId, file, data }) => {
          const outcome = await upload({ entryId, sha256: file.sha256, data });
          // The upload is a plain HTTP request, not an oRPC mutation: refresh the list ourselves.
          if (outcome.ok) void status.refetch();
          return outcome;
        },
        onUninstall: async ({ entryId, packIds }) => {
          const entry = status.data.entries.find(
            (candidate) => candidate.meta.id === entryId,
          );
          const meta = entry?.meta;
          const name = meta?.name ?? "Unknown speech engine";
          if (packIds) {
            const labels = entry?.packs
              .filter((pack) => packIds.includes(pack.id))
              .map((pack) => pack.label)
              .join("; ");
            const removed = await confirm.confirmAction({
              action: "uninstall",
              type: "language pack",
              name: labels || "Unknown language pack",
              effect:
                "Every server deletes its own copy. Calls in these languages switch to another speech engine.",
            });
            if (removed) uninstall.mutate({ entryId, packIds });
            return;
          }
          const ok =
            meta?.setup === "install"
              ? await confirm.confirmAction({
                  action: "uninstall",
                  type: "speech engine",
                  name,
                  effect:
                    "Every server deletes its own copy. Calls that use it switch to another speech engine.",
                })
              : await confirm.confirmDelete({
                  type: "connection",
                  name: `the connection to ${name}`,
                  loses: "Calls that use it switch to another speech engine.",
                });
          if (ok) uninstall.mutate({ entryId });
        },
        onSave: ({ entryId, ...values }) =>
          configure.mutate({ entryId, ...values }),
        onTest: ({ entryId, ...values }) => {
          setTesting(entryId);
          test.mutate(
            { entryId, ...values },
            {
              onSuccess: (result: ConnectionTestResult) =>
                setTestResults((previous) => ({
                  ...previous,
                  [entryId]: result,
                })),
              onSettled: () => setTesting(undefined),
            },
          );
        },
      }}
    />
  );
}
