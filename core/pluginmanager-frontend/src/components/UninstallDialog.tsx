import React, { useState } from "react";
import {
  actionWording,
  Alert,
  AlertContent,
  Checkbox,
  ConfirmationModal,
  Dialog,
  DialogCancel,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  QueryErrorState,
  Spinner,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { countLabel, doneText } from "@checkstack/common";
import {
  PluginManagerApi,
  type UninstallPreview,
} from "@checkstack/pluginmanager-common";
import { nameList, titlesFor } from "./pluginDisplay.logic";
import {
  initialUninstallChoices,
  type UninstallChoices,
} from "./uninstallChoices.logic";

interface UninstallDialogProps {
  /** The package whose removal uninstalls the plugin. */
  packageName: string;
  /** The plugin's display name. */
  title: string;
  onClose: () => void;
}

/**
 * Asks before a plugin is uninstalled. The question only appears together with
 * what the uninstall takes with it: until that is known (or when it cannot be
 * read) there is nothing to confirm. Mount it per plugin, so every dialog
 * starts from the safe choices (keep the data).
 */
export const UninstallDialog: React.FC<UninstallDialogProps> = ({
  packageName,
  title,
  onClose,
}) => {
  const client = usePluginClient(PluginManagerApi);
  const preview = client.previewUninstall.useGatedQuery({ pluginName: packageName });
  const [choices, setChoices] = useState(initialUninstallChoices);
  const uninstall = client.uninstall.useMutation({
    toast: {
      ok: doneText({ thing: title, done: "uninstalled" }),
      fail: `Could not uninstall ${title}`,
    },
    onSuccess: onClose,
  });
  const wording = actionWording({ action: "uninstall", type: "plugin", name: title, effect: "" });

  if (preview.state !== "ready") {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>{wording.title}</DialogTitle>
            <DialogDescription>
              First, Checkstack looks up what else stops working.
            </DialogDescription>
          </DialogHeader>
          {preview.state === "error" ? (
            <QueryErrorState
              error={preview.error}
              resource="what this uninstall affects"
              onRetry={() => void preview.refetch()}
            />
          ) : (
            <Spinner label="Loading..." />
          )}
          <DialogFooter>
            <DialogCancel>Cancel</DialogCancel>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <ConfirmationModal
      open
      onOpenChange={onClose}
      onConfirm={() =>
        uninstall.mutate({ pluginName: packageName, ...choices, confirm: packageName })
      }
      title={wording.title}
      confirmPhrase={title}
      confirmLabel={wording.button}
      pendingLabel={wording.running}
      tone="danger"
      pending={uninstall.isPending}
      description={
        <UninstallDescription
          title={title}
          preview={preview.data}
          choices={choices}
          onChange={(change) => setChoices((previous) => ({ ...previous, ...change }))}
        />
      }
    />
  );
};

const Choice: React.FC<{
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}> = ({ id, checked, onChange, children }) => (
  <div className="flex items-start gap-2">
    <Checkbox id={id} checked={checked} onCheckedChange={onChange} className="mt-0.5" />
    <Label htmlFor={id} className="leading-snug">
      {children}
    </Label>
  </div>
);

const UninstallDescription: React.FC<{
  title: string;
  preview: UninstallPreview;
  choices: UninstallChoices;
  onChange: (change: Partial<UninstallChoices>) => void;
}> = ({ title, preview, choices, onChange }) => {
  const { titles } = preview;
  const siblings = titlesFor({ packages: preview.siblings, titles }).filter(
    (name) => name !== title,
  );
  const dependents = titlesFor({ packages: preview.dependents, titles });
  const dependentNames = nameList({ names: dependents });
  const alsoDependents = choices.cascade && dependents.length > 0;
  const sharedWith = preview.schemasKept.map(({ ownedBy }) =>
    ownedBy ? (titles[ownedBy] ?? "another plugin") : "a plugin that is part of Checkstack",
  );
  return (
    <div className="space-y-3 text-sm">
      <p>
        Everything {title} adds stops working on all servers at once: its pages,
        and any checks, connections or notification channels that use it. No
        restart is needed.
      </p>
      <p>
        Its data is kept unless you delete it below. Install the plugin again to
        get it back.
      </p>
      {siblings.length > 0 ? (
        <p>
          {nameList({ names: siblings })} came in the same package and{" "}
          {siblings.length === 1 ? "is" : "are"} uninstalled too.
        </p>
      ) : undefined}
      {dependents.length > 0 ? (
        <Alert tone="warning">
          <AlertContent className="text-sm">
            {dependentNames} {dependents.length === 1 ? "needs" : "need"} {title}{" "}
            and {dependents.length === 1 ? "stops" : "stop"} working too.
          </AlertContent>
        </Alert>
      ) : undefined}
      <div className="space-y-2">
        {dependents.length > 0 ? (
          <Choice
            id="cascade"
            checked={choices.cascade}
            onChange={(cascade) => onChange({ cascade })}
          >
            Also uninstall {dependentNames}
          </Choice>
        ) : undefined}
        {preview.schemasToDrop.length > 0 ? (
          <Choice
            id="del-schema"
            checked={choices.deleteSchema}
            onChange={(deleteSchema) => onChange({ deleteSchema })}
          >
            Delete the plugin&apos;s database tables
            {alsoDependents ? `, and those of ${dependentNames}` : ""}. This cannot
            be undone.
          </Choice>
        ) : undefined}
        <Choice
          id="del-configs"
          checked={choices.deleteConfigs}
          onChange={(deleteConfigs) => onChange({ deleteConfigs })}
        >
          Delete the plugin&apos;s settings (
          {countLabel({
            count: preview.pluginConfigCount,
            singular: "saved entry",
            plural: "saved entries",
          })}
          ){alsoDependents ? `, and those of ${dependentNames}` : ""}. This cannot be
          undone.
        </Choice>
      </div>
      {sharedWith.length > 0 ? (
        <p className="text-muted-foreground">
          Data shared with {nameList({ names: [...new Set(sharedWith)] })} is kept
          in any case.
        </p>
      ) : undefined}
    </div>
  );
};
