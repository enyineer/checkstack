import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { ConfirmProvider } from "@checkstack/ui";
import type { MirrorRule } from "@checkstack/outbound-proxy-common";
import { MirrorsSection } from "./MirrorsSection";

afterEach(() => cleanup());

const rule: MirrorRule = {
  id: "r1",
  name: "Mirror",
  enabled: true,
  match: "https://github.com",
  replaceWith: "https://mirror.example.com/github",
  credentialsScheme: "bearer",
  credentialsSecretName: "mirror-token",
};

const section = (secretNames: string[] | undefined) =>
  render(
    <ConfirmProvider>
      <MirrorsSection
      saved={[rule]}
      secretNames={secretNames}
      saving={false}
      onSave={async () => {}}
      onTest={async () => {
        throw new Error("not used");
      }}
      />
    </ConfirmProvider>,
  );

describe("mirror rule credentials", () => {
  it("does not claim a secret is gone when the names could not be read", () => {
    const view = section(undefined);
    expect(view.queryByText("That secret no longer exists.")).toBeNull();
    expect(
      view.getByText(/The list of secrets could not be read/),
    ).toBeTruthy();
  });

  it("says so when the list was read and lacks the name", () => {
    expect(
      section([]).getByText("That secret no longer exists."),
    ).toBeTruthy();
  });
});
