import React, { useState } from "react";
import {
  Tabs,
  Input,
  Label,
  Button,
  DynamicForm,
  FormError,
  QueryErrorState,
  Spinner,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { extractErrorMessage, type PluginSource } from "@checkstack/common";
import {
  PluginManagerApi,
  type InstallSource,
} from "@checkstack/pluginmanager-common";
import { buildInstallSource } from "./installSource.logic";

interface Props {
  onSubmit: (source: PluginSource) => void;
  isLoading?: boolean;
}

/**
 * Source picker. The tabs are whatever install sources the host's installer
 * registry has registered (`listInstallSources`): built-ins (npm, tarball
 * upload, GitHub release) and any a plugin contributed. A `form` source renders
 * its fields as a schema-driven form; an `upload` source posts the tarball to
 * the multipart endpoint at `/api/pluginmanager/upload-tarball`, which stores
 * the bytes in `plugin_artifacts` and returns an `artifactId`.
 */
export const SourceForm: React.FC<Props> = ({ onSubmit, isLoading }) => {
  const client = usePluginClient(PluginManagerApi);
  const read = client.listInstallSources.useGatedQuery();
  const sources = read.state === "ready" ? read.data.sources : [];
  const [selected, setSelected] = useState<string | undefined>();
  const active = sources.find((s) => s.id === selected) ?? sources[0];

  if (read.state === "loading" || read.state === "idle") {
    return <Spinner label="Loading sources..." />;
  }
  if (read.state === "error") {
    return (
      <QueryErrorState
        compact
        error={read.error}
        resource="the install sources"
        onRetry={() => void read.refetch()}
      />
    );
  }
  if (!active) {
    return (
      <p className="text-sm text-muted-foreground">
        This instance has no plugin install sources registered.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <Tabs
        items={sources.map((s) => ({ id: s.id, label: s.label }))}
        value={active.id}
        onValueChange={setSelected}
      />
      {active.description ? (
        <p className="text-sm text-muted-foreground">{active.description}</p>
      ) : undefined}
      {/* Keyed so switching tabs resets the draft. */}
      {active.input === "upload" ? (
        <UploadSourceForm
          key={active.id}
          source={active}
          onSubmit={onSubmit}
          isLoading={isLoading}
        />
      ) : (
        <FieldsSourceForm
          key={active.id}
          source={active}
          onSubmit={onSubmit}
          isLoading={isLoading}
        />
      )}
    </div>
  );
};

const FieldsSourceForm: React.FC<Props & { source: InstallSource }> = ({
  source,
  onSubmit,
  isLoading,
}) => {
  const [value, setValue] = useState<Record<string, unknown>>({});
  const [valid, setValid] = useState(false);
  return (
    <div className="space-y-3">
      <DynamicForm
        schema={source.fields ?? { type: "object", properties: {} }}
        value={value}
        onValueChange={setValue}
        onDefaultsFilled={setValue}
        onValidChange={setValid}
      />
      <Button
        disabled={!valid || isLoading}
        onClick={() => onSubmit(buildInstallSource({ id: source.id, values: value }))}
      >
        Preview install
      </Button>
    </div>
  );
};

const UploadSourceForm: React.FC<Props & { source: InstallSource }> = ({
  source,
  onSubmit,
  isLoading,
}) => {
  const [file, setFile] = useState<File | undefined>();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor="source-upload-file">Tarball (.tgz)</Label>
        <Input
          id="source-upload-file"
          type="file"
          accept=".tgz,.tar.gz"
          onChange={(e) => setFile(e.target.files?.[0])}
        />
        <p className="text-xs text-muted-foreground">
          Pack with <code>bunx @checkstack/scripts plugin-pack</code>.
        </p>
      </div>
      <FormError>{error}</FormError>
      <Button
        disabled={!file || uploading || isLoading}
        onClick={async () => {
          if (!file) return;
          setUploading(true);
          setError(undefined);
          try {
            const fd = new FormData();
            fd.append("file", file);
            const resp = await fetch("/api/pluginmanager/upload-tarball", {
              method: "POST",
              body: fd,
            });
            if (!resp.ok) throw new Error(await resp.text());
            const { artifactId } = (await resp.json()) as { artifactId: string };
            onSubmit(
              buildInstallSource({
                id: source.id,
                values: { artifactId, filename: file.name },
              }),
            );
          } catch (error_) {
            setError(extractErrorMessage(error_));
          } finally {
            setUploading(false);
          }
        }}
      >
        {uploading ? "Uploading..." : "Upload and preview"}
      </Button>
    </div>
  );
};
