import React from "react";
import { CHANGES_SAVED } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ScriptPackagesApi,
  type SizeCapConfig,
} from "@checkstack/script-packages-common";
import {
  FormGrid,
  FormRow,
  NumberInput,
  SettingsSaveBar,
  useEditorForm,
} from "@checkstack/ui";
import { sizeLimitProblem } from "../pages/size-limit.logic";

const MB = 1024 * 1024;

/** How large all installed packages may be together. */
export const SizeLimitSettings: React.FC<{ config: SizeCapConfig }> = ({ config }) => {
  const client = usePluginClient(ScriptPackagesApi);
  const save = client.setSizeCapConfig.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the size limit" },
  });
  const editor = useEditorForm({
    data: config,
    key: ({ warnBytes, blockBytes }) => `${warnBytes}-${blockBytes}`,
    toForm: (stored): { warnMb: number | null; blockMb: number | null } => ({
      warnMb: stored.warnBytes / MB,
      blockMb: stored.blockBytes / MB,
    }),
    initial: { warnMb: null, blockMb: null },
  });
  const { warnMb, blockMb } = editor.form;

  const onSave = () =>
    editor.submit(async (form) => {
      if (form.warnMb === null || form.blockMb === null) return;
      await save.mutateAsync({
        warnBytes: Math.round(form.warnMb * MB),
        blockBytes: Math.round(form.blockMb * MB),
      });
    });

  return (
    <div className="space-y-4">
      <FormGrid columns={2}>
        <FormRow
          label="Warn at"
          htmlFor="warn-mb"
          hint="The page shows a warning above this size."
        >
          <NumberInput
            id="warn-mb"
            value={warnMb}
            onValueChange={(next) => editor.patch({ warnMb: next })}
            optional
            min={1}
            unit="MB"
            disabled={!save.allowed}
          />
        </FormRow>
        <FormRow
          label="Do not install above"
          htmlFor="block-mb"
          hint="The size of all packages together."
        >
          <NumberInput
            id="block-mb"
            value={blockMb}
            onValueChange={(next) => editor.patch({ blockMb: next })}
            optional
            min={1}
            unit="MB"
            disabled={!save.allowed}
          />
        </FormRow>
      </FormGrid>
      {save.allowed && (
        <SettingsSaveBar
          dirty={editor.dirty}
          pending={save.isPending}
          onSave={() => void onSave()}
          onDiscard={editor.reset}
          blockedReason={sizeLimitProblem({ warnMb, blockMb })}
        />
      )}
    </div>
  );
};
