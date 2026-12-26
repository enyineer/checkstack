import React, { useState } from "react";
import { useNavigate } from "react-router";
import {
  SettingsPageLayout,
  SettingsSection,
  Alert,
  AlertIcon,
  AlertContent,
  useConfirm,
  useToast,
  formatBytes,
  CodeBlock,
  Disclosure,
  FactList,
  standaloneLinkClass,
} from "@checkstack/ui";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import {
  resolveRoute,
  userFacingErrorText,
  type PluginSource,
} from "@checkstack/common";
import {
  PluginManagerApi,
  pluginManagerAccess,
  pluginManagerRoutes,
  type InstallPreview,
} from "@checkstack/pluginmanager-common";
import { ShieldExclamationPoint } from "lucide-react";
import { PluginProblemAlert, ProblemReport } from "../components/PluginProblems";
import { SourceForm } from "../components/SourceForm";
import {
  codeIn,
  compatibilityReason,
  INSTALL_ACTION,
  installFailure,
  installOutcome,
  installEffect,
  whatItBrings,
  type PluginProblem,
} from "../components/pluginDisplay.logic";

/** The plugin's display name, from its preview. */
const titleOf = ({ titles, primary }: InstallPreview): string =>
  titles[primary.name] ?? "This plugin";

const InstallPluginPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const { allowed, loading: accessLoading } = accessApi.useAccess(
    pluginManagerAccess.manage,
  );

  const confirm = useConfirm();
  const toast = useToast();
  const [problem, setProblem] = useState<PluginProblem | undefined>();
  /** A preview that says the install would fail. There is nothing to confirm then. */
  const [refused, setRefused] = useState<InstallPreview | undefined>();

  const installMutation = client.install.useMutation();

  const install = async ({
    source,
    preview,
  }: {
    source: PluginSource;
    preview: InstallPreview;
  }) => {
    const title = titleOf(preview);
    try {
      const result = await installMutation.mutateAsync({
        source,
        confirm: preview.primary.name,
      });
      // An install that did not reach every server is not a success.
      const { complete, text } = installOutcome({ title, ...result });
      if (complete) toast.success(text);
      else toast.warning(text);
      navigate(resolveRoute(pluginManagerRoutes.routes.installed));
    } catch (error) {
      setProblem(
        installFailure({ title, preview, message: userFacingErrorText({ error }) }),
      );
    }
  };

  /** Show the preview and install only once the administrator types the name. */
  const confirmInstall = async ({
    source,
    preview,
  }: {
    source: PluginSource;
    preview: InstallPreview;
  }) => {
    const confirmed = await confirm.confirmAction({
      action: INSTALL_ACTION[preview.change],
      type: "plugin",
      name: titleOf(preview),
      effect: installEffect({ preview }),
      details: <InstallDescription preview={preview} />,
      typeToConfirm: true,
    });
    if (confirmed) await install({ source, preview });
  };

  const previewMutation = client.previewInstall.useMutation({
    onSuccess: (preview, { source }) => {
      if (preview.compatibilityIssues.length > 0) setRefused(preview);
      else void confirmInstall({ source, preview });
    },
    onError: (error) => {
      const message = userFacingErrorText({ error });
      setProblem({
        tone: "danger",
        headline: "Could not get this plugin",
        reason: message.replace(/ \[CSP\d{3}\]$/, ""),
        report: undefined,
        code: codeIn(message),
      });
    },
  });

  const handleSourceSubmit = (source: PluginSource) => {
    setProblem(undefined);
    setRefused(undefined);
    previewMutation.mutate({ source });
  };

  return (
    <SettingsPageLayout
      title="Install plugin"
      description="Add a plugin from npm, a GitHub release or a file."
      loading={accessLoading}
      allowed={allowed}
    >
      <Alert tone="warning">
        <AlertIcon>
          <ShieldExclamationPoint className="h-5 w-5" aria-hidden />
        </AlertIcon>
        <AlertContent className="text-sm text-foreground">
          <strong>A plugin can do everything Checkstack can.</strong> It can read
          and change all data, including secrets. Only install plugins from
          people you trust.
        </AlertContent>
      </Alert>

      <SettingsSection
        id="source"
        title="Source"
        description="You see what the plugin brings before anything is installed."
        className="mt-6"
      >
        <div>
          <SourceForm
            onSubmit={handleSourceSubmit}
            isLoading={previewMutation.isPending || installMutation.isPending}
          />
          {problem ? <PluginProblemAlert problem={problem} /> : undefined}
          {refused ? <RefusedInstall preview={refused} /> : undefined}
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
};

/** Why this plugin cannot be installed here. It takes the place of the question. */
const RefusedInstall: React.FC<{ preview: InstallPreview }> = ({ preview }) => {
  const { compatibilityIssues, titles } = preview;
  const reasons = [
    ...new Set(compatibilityIssues.map((issue) => compatibilityReason({ issue, titles }))),
  ];
  return (
    <Alert tone="danger" className="mt-4">
      <AlertContent className="min-w-0 text-sm">
        <strong>{titleOf(preview)} cannot be installed</strong>
        {reasons.map((reason) => (
          <p key={reason}>{reason}</p>
        ))}
        <ProblemReport
          report={compatibilityIssues.map(({ message }) => message).join("\n")}
          code={compatibilityIssues[0]?.code}
        />
      </AlertContent>
    </Alert>
  );
};

const InstallDescription: React.FC<{ preview: InstallPreview }> = ({
  preview,
}) => {
  const { primary, packages, change, installedVersion } = preview;
  const author =
    typeof primary.author === "string" ? primary.author : primary.author.name;
  return (
    <div className="space-y-3 text-sm">
      {primary.description ? <p>{primary.description}</p> : undefined}
      <p>It can read and change all data in Checkstack, including secrets.</p>
      {change === "install" ? undefined : (
        <p>
          If {primary.version} does not start, {installedVersion} keeps running.
        </p>
      )}
      {change === "downgrade" ? (
        <Alert tone="warning">
          <AlertContent className="text-sm">
            What {installedVersion} changed in the database stays changed. Ask the
            plugin&apos;s author whether {primary.version} can work with it.
          </AlertContent>
        </Alert>
      ) : undefined}
      {preview.hasInstallScripts ? (
        <Alert tone="warning">
          <AlertContent className="text-sm">
            This plugin runs programs of its own on your servers while it is
            being installed.
          </AlertContent>
        </Alert>
      ) : undefined}
      <FactList
        size="sm"
        facts={[
          { label: "Author", value: author },
          { label: "License", value: primary.license },
          primary.homepage !== undefined && {
            label: "Website",
            value: (
              <a
                href={primary.homepage}
                target="_blank"
                rel="noreferrer"
                className={`${standaloneLinkClass} [overflow-wrap:anywhere]`}
              >
                {primary.homepage}
              </a>
            ),
          },
          { label: "Brings", value: whatItBrings({ preview }) },
          { label: "Size", value: formatBytes(preview.totalSizeBytes) },
        ]}
      />
      <Disclosure label="Packages" className="text-xs text-muted-foreground">
        <ul className="mt-1 space-y-0.5">
          {packages.map(({ name, version }) => (
            <li key={name} className="[overflow-wrap:anywhere]">
              {name}, v{version}
            </li>
          ))}
        </ul>
      </Disclosure>
      {primary.checkstack.usageInstructions ? (
        <Disclosure label="Instructions from the author">
          <CodeBlock
            code={primary.checkstack.usageInstructions}
            ariaLabel="Instructions from the author"
            wrap
            className="mt-2"
          />
        </Disclosure>
      ) : undefined}
    </div>
  );
};

export const InstallPluginPage = wrapInSuspense(InstallPluginPageContent);
