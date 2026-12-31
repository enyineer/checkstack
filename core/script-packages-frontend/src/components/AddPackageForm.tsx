import React from "react";
import { doneText } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  PackageVersionSchema,
  ScriptPackagesApi,
} from "@checkstack/script-packages-common";
import { Button, FormRow, FormRowAction } from "@checkstack/ui";
import { PackageNameCombobox } from "./PackageNameCombobox";
import { PackageVersionCombobox } from "./PackageVersionCombobox";
import { applyLatestDistTag, versionFromHit } from "./version-autofill";

/**
 * The rule the server applies to a version, while it is typed. An empty field
 * says nothing: the button is off then.
 */
function versionProblem({ version }: { version: string }): string | undefined {
  if (version === "") return undefined;
  const parsed = PackageVersionSchema.safeParse(version);
  return parsed.success ? undefined : parsed.error.issues[0]?.message;
}

/**
 * Allow one more package: its name and one exact version. On a phone the
 * fields stand below each other, so the suggestions have the width of the
 * screen.
 */
export const AddPackageForm: React.FC = () => {
  const client = usePluginClient(ScriptPackagesApi);
  const addMutation = client.addPackage.useGatedMutation({
    toast: {
      ok: doneText({ thing: "Package", done: "added" }),
      fail: "Could not add the package",
    },
  });
  const [name, setName] = React.useState("");
  const [version, setVersion] = React.useState("");
  const pinned = version.trim();
  const problem = versionProblem({ version: pinned });

  return (
    <form
      noValidate
      className="flex flex-col gap-3 sm:flex-row sm:items-start"
      onSubmit={(event) => {
        event.preventDefault();
        addMutation.mutate(
          { name: name.trim(), version: pinned },
          {
            onSuccess: () => {
              setName("");
              setVersion("");
            },
          },
        );
      }}
    >
      <FormRow label="Package" htmlFor="pkg-name" className="min-w-0 sm:flex-1">
        <PackageNameCombobox
          id="pkg-name"
          value={name}
          onValueChange={(next) => {
            // A typed name is another package, so its version is not known yet.
            setName(next);
            setVersion("");
          }}
          onSelect={(hit) => {
            setName(hit.name);
            setVersion(versionFromHit(hit));
          }}
          placeholder="lodash"
        />
      </FormRow>
      <FormRow
        label="Version"
        htmlFor="pkg-version"
        error={problem}
        className="min-w-0 sm:w-48"
      >
        <PackageVersionCombobox
          id="pkg-version"
          packageName={name.trim()}
          value={version}
          onValueChange={setVersion}
          onVersionsLoaded={({ latest }) =>
            // Fills an empty field only: a typed version is never replaced.
            setVersion((current) => applyLatestDistTag({ current, latest }))
          }
          placeholder="4.17.21"
        />
      </FormRow>
      <FormRowAction>
        <Button
          type="submit"
          className="w-full sm:w-auto"
          disabled={
            name.trim() === "" ||
            pinned === "" ||
            problem !== undefined ||
            addMutation.isPending
          }
        >
          Add
        </Button>
      </FormRowAction>
    </form>
  );
};
