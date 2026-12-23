import React, { useState } from "react";
import { useNavigate } from "react-router";
import {
  SettingsPageLayout,
  SettingsSection,
  Alert,
  AlertIcon,
  AlertContent,
  Badge,
  useConfirm,
  useToast,
  formatBytes,
  CodeBlock,
  Disclosure,
} from "@checkstack/ui";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { PLUGIN_ERRORS_DOC_PATH, extractErrorMessage, resolveRoute } from "@checkstack/common";
import {
  PluginManagerApi,
  pluginManagerAccess,
  pluginManagerRoutes,
  type PluginSource,
  type InstallPreview,
} from "@checkstack/pluginmanager-common";
import { ShieldExclamationPoint} from "lucide-react";
import { InstallFailure } from "../components/PluginProblems";
import { SourceForm } from "../components/SourceForm";
import {
  INSTALL_VERB,
  installOutcome,
  installTitle,
} from "../components/pluginDisplay.logic";

const InstallPluginPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);
  const navigate = useNavigate();
  const { allowed, loading: accessLoading } = accessApi.useAccess(
    pluginManagerAccess.manage,
  );

  const confirm = useConfirm();
  const toast = useToast();
  const [failure, setFailure] = useState<
    { headline: string; message: string } | undefined
  >();

  const installMutation = client.install.useMutation({
    toast: { fail: "The plugin was not installed" },
    onSuccess: (result) => {
      // An install that did not reach every instance is not a success.
      const { complete, text } = installOutcome(result);
      if (complete) toast.success(text);
      else toast.warning(text);
      navigate(resolveRoute(pluginManagerRoutes.routes.installed));
    },
    onError: (error) => {
      setFailure({
        headline: "The plugin was not installed",
        message: extractErrorMessage(error, "The server gave no reason."),
      });
    },
  });

  /** Show the preview and install only once the operator types the name. */
  const confirmInstall = async ({
    source,
    preview,
  }: {
    source: PluginSource;
    preview: InstallPreview;
  }) => {
    const blockable = preview.compatibilityIssues.length > 0;
    const confirmed = await confirm({
      title: installTitle({ preview }),
      description: <InstallDescription preview={preview} />,
      confirmPhrase: preview.primary.name,
      confirmLabel: blockable ? "Compatibility issues - fix first" : INSTALL_VERB[preview.change],
      variant: "warning",
    });
    if (confirmed) {
      installMutation.mutate({ source, confirm: preview.primary.name });
    }
  };

  const previewMutation = client.previewInstall.useMutation({
    onSuccess: (result, { source }) => {
      void confirmInstall({ source, preview: result });
    },
    onError: (error) => {
      setFailure({
        headline: "This plugin cannot be installed",
        message: extractErrorMessage(error, "The server gave no reason."),
      });
    },
  });

  const handleSourceSubmit = (source: PluginSource) => {
    setFailure(undefined);
    previewMutation.mutate({ source });
  };

  return (
    <SettingsPageLayout
      title="Install plugin"
      description="Add a plugin from npm, a GitHub release or an uploaded tarball."
      loading={accessLoading}
      allowed={allowed}
    >
      <Alert variant="warning">
        <AlertIcon>
          <ShieldExclamationPoint className="h-5 w-5" aria-hidden />
        </AlertIcon>
        <AlertContent className="text-sm text-foreground">
          <strong>Plugins run with full platform access.</strong> They can read
          and write any data, including secrets. Only install plugins from
          sources you trust. Malicious plugins can exfiltrate sensitive data and
          damage your platform.
        </AlertContent>
      </Alert>

      <SettingsSection
        id="source"
        title="Source"
        description="Install from npm, a GitHub release or an uploaded tarball. You review a preview before anything is installed."
        className="mt-6"
      >
        <div>
          <SourceForm
            onSubmit={handleSourceSubmit}
            isLoading={previewMutation.isPending || installMutation.isPending}
          />
          {failure ? <InstallFailure {...failure} /> : undefined}
        </div>
      </SettingsSection>
    </SettingsPageLayout>
  );
};

const InstallDescription: React.FC<{ preview: InstallPreview }> = ({
  preview,
}) => {
  const compatibilityIssues = preview.compatibilityIssues;
  const author =
    typeof preview.primary.author === "string"
      ? preview.primary.author
      : preview.primary.author.name;

  return (
    <div className="space-y-3">
      <p>{preview.primary.description}</p>
      {preview.change === "install" ? undefined : (
        <p className="text-sm">
          The running version is replaced on every instance and its data is kept.
          If {preview.primary.version} does not start, {preview.installedVersion}{" "}
          keeps running.
        </p>
      )}
      {preview.change === "downgrade" ? (
        <Alert variant="warning">
          <p className="text-sm">
            Database changes of {preview.installedVersion} are not undone. Check
            with the plugin&apos;s author that {preview.primary.version} can work
            with them.
          </p>
        </Alert>
      ) : undefined}
      <div className="text-xs text-muted-foreground space-y-1">
        <div>
          <strong>Author:</strong> {author}
        </div>
        <div>
          <strong>License:</strong> {preview.primary.license}
        </div>
        {preview.primary.homepage ? (
          <div>
            <strong>Homepage:</strong>{" "}
            <a
              href={preview.primary.homepage}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              {preview.primary.homepage}
            </a>
          </div>
        ) : undefined}
      </div>
      {preview.packages.length > 1 ? (
        <div className="space-y-1">
          <strong className="text-sm">Bundle:</strong>
          <div className="flex flex-wrap gap-1">
            {preview.packages.map((p) => (
              <Badge key={p.name} variant="secondary">
                {p.name}@{p.version}
              </Badge>
            ))}
          </div>
        </div>
      ) : undefined}
      <div className="text-xs text-muted-foreground">
        Total size: {formatBytes(preview.totalSizeBytes)}
      </div>
      {preview.hasInstallScripts ? (
        <Alert variant="warning">
          <p className="text-sm">
            This plugin opted in to running install scripts (
            <code>postinstall</code> etc.). These run with platform privileges.
            Confirm only if you trust this source.
          </p>
        </Alert>
      ) : undefined}
      {preview.primary.checkstack.usageInstructions ? (
        <Disclosure label="Usage instructions">
          <CodeBlock
            code={preview.primary.checkstack.usageInstructions}
            ariaLabel="Usage instructions"
            wrap
            className="mt-2"
          />
        </Disclosure>
      ) : undefined}
      {compatibilityIssues.length > 0 ? (
        <Alert variant="error">
          <div className="text-sm">
            <strong>Compatibility issues - install will fail:</strong>
            <ul className="list-disc pl-5 mt-1">
              {compatibilityIssues.map((iss, i) => (
                <li key={i}>
                  {iss.message}{" "}
                  <a
                    className="underline"
                    href={`${PLUGIN_ERRORS_DOC_PATH}#${iss.code.toLowerCase()}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Learn more
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </Alert>
      ) : undefined}
      <p className="text-sm">
        Type <code>{preview.primary.name}</code> to confirm.
      </p>
    </div>
  );
};

export const InstallPluginPage = wrapInSuspense(InstallPluginPageContent);
