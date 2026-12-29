import React from "react";
import { CHANGES_SAVED } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ScriptPackagesApi,
  registryAddress,
  type RegistryConfig,
} from "@checkstack/script-packages-common";
import {
  Button,
  FormRow,
  Input,
  SettingsSaveBar,
  Toggle,
  useConfirm,
  useEditorForm,
} from "@checkstack/ui";

/**
 * Where packages are downloaded from. The token is write-only: the server only
 * says whether there is one, and an empty field keeps it.
 */
export const RegistrySettings: React.FC<{ config: RegistryConfig }> = ({
  config,
}) => {
  const client = usePluginClient(ScriptPackagesApi);
  const confirm = useConfirm();
  const save = client.setRegistryConfig.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the npm registry" },
  });
  const removeToken = client.setRegistryConfig.useGatedMutation({
    toast: { ok: CHANGES_SAVED },
  });
  const editor = useEditorForm({
    data: config,
    // A save changes `updatedAt`, so the form starts again from what is stored.
    key: ({ updatedAt }) => updatedAt?.toISOString() ?? "registry",
    toForm: ({ registryUrl, ignoreScripts }) => ({ registryUrl, ignoreScripts, token: "" }),
    initial: { registryUrl: "", ignoreScripts: true, token: "" },
  });
  const { registryUrl, ignoreScripts, token } = editor.form;

  // The server never sends a saved token to another address.
  const needsToken =
    config.hasAuthToken &&
    token === "" &&
    registryAddress(config.registryUrl) !== registryAddress(registryUrl.trim());

  const onSave = async () => {
    const saved = await editor.submit((form) =>
      save.mutateAsync({
        registryUrl: form.registryUrl.trim(),
        scopedRegistries: config.scopedRegistries,
        ignoreScripts: form.ignoreScripts,
        ...(form.token === "" ? {} : { authToken: form.token }),
      }),
    );
    if (saved) editor.fillDefaults((form) => ({ ...form, token: "" }));
  };

  const onRemoveToken = () =>
    confirm.confirmAction({
      action: "remove",
      type: "token",
      name: "the access token",
      effect: "Private packages of this registry can then no longer be installed.",
      // Sends what is stored, so other edits on this form are not saved with it.
      run: () =>
        removeToken.mutateAsync({
          registryUrl: config.registryUrl,
          scopedRegistries: config.scopedRegistries,
          ignoreScripts: config.ignoreScripts,
          authToken: "",
        }),
    });

  return (
    <div className="space-y-4">
      <FormRow
        label="Address"
        htmlFor="registry-url"
        hint="Where packages are downloaded from. Change it if your company has its own registry."
      >
        <Input
          id="registry-url"
          value={registryUrl}
          onChange={(event) => editor.patch({ registryUrl: event.target.value })}
          disabled={!save.allowed}
          placeholder="https://registry.npmjs.org/"
        />
      </FormRow>
      {save.allowed && (
        <FormRow
          label="Access token"
          htmlFor="registry-token"
          optional
          hint="Only needed for private packages."
        >
          <Input
            id="registry-token"
            type="password"
            autoComplete="off"
            value={token}
            onChange={(event) => editor.patch({ token: event.target.value })}
            placeholder={
              needsToken
                ? "Enter it again for the new address"
                : config.hasAuthToken
                  ? "Saved. Leave empty to keep it."
                  : undefined
            }
          />
        </FormRow>
      )}
      <FormRow
        label="Do not run install scripts"
        htmlFor="registry-ignore-scripts"
        inline
        hint="Some packages start a program of their own while they are installed. Leave this on unless a package needs it."
      >
        <Toggle
          id="registry-ignore-scripts"
          ariaLabel="Do not run install scripts"
          checked={ignoreScripts}
          onCheckedChange={(next) => editor.patch({ ignoreScripts: next })}
          disabled={!save.allowed}
        />
      </FormRow>
      {save.allowed && (
        <SettingsSaveBar
          dirty={editor.dirty}
          pending={save.isPending}
          onSave={() => void onSave()}
          onDiscard={editor.reset}
          blockedReason={
            registryUrl.trim() === ""
              ? "Enter the address"
              : needsToken
                ? "Enter the access token for the new address, or remove the saved one first"
                : undefined
          }
        >
          {config.hasAuthToken && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => void onRemoveToken()}
              disabled={save.isPending}
            >
              Remove token
            </Button>
          )}
        </SettingsSaveBar>
      )}
    </div>
  );
};
