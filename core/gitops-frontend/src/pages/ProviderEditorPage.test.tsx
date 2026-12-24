import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { Navigate, Route, Routes } from "react-router";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { GitOpsApi, gitopsAccess } from "@checkstack/gitops-common";
import { githubProviderForm, gitlabProviderForm } from "../test-provider-forms";
import { ProviderEditorPage } from "./ProviderEditorPage";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;
const READ = ruleId(gitopsAccess.provider.read);
const MANAGE = ruleId(gitopsAccess.provider.manage);

const types = [
  { id: "github", label: "GitHub", description: "GitHub.com or Enterprise", configSchema: githubProviderForm.toJsonSchema() },
  { id: "gitlab", label: "GitLab", configSchema: gitlabProviderForm.toJsonSchema() },
];

const stored = {
  id: "p1",
  type: "github",
  target: "acme/platform",
  pathPattern: "checkstack/**/*.yaml",
  baseUrl: null,
  hasAuthToken: true,
  syncInterval: 300,
  deletionPolicy: "orphan" as const,
  config: {},
  lastSyncAt: null,
  lastSyncError: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

/** The editor under its settings routes, and the providers list it returns to. */
const editorAt = (start: string) => (
  <Routes>
    <Route path="/" element={<Navigate to={start} replace />} />
    <Route path="/settings/gitops/provider/new" element={<ProviderEditorPage />} />
    <Route path="/settings/gitops/provider/:providerId" element={<ProviderEditorPage />} />
    <Route path="/settings/gitops/providers" element={<p>Providers list</p>} />
  </Routes>
);

function renderEditor({ start, rules = [READ, MANAGE] }: { start: string; rules?: string[] }) {
  return renderPlugin({
    ui: editorAt(start),
    as: userPersona({ rules }),
    apis: [
      mockApi(GitOpsApi, {
        listProviderTypes: async () => types,
        listProviders: async () => [stored],
        createProvider: async () => ({ id: "p2" }),
        updateProvider: async () => ({ success: true }),
      }),
    ],
  });
}

const mutationCalls = (view: Awaited<ReturnType<typeof renderEditor>>, procedure: string) =>
  view.calls.filter((call) => call.procedure === procedure);

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const field = (view: Awaited<ReturnType<typeof renderEditor>>, key: string) => {
  const input = view.container.querySelector<HTMLInputElement>(`#gp-field-${key}`);
  if (!input) throw new Error(`no field ${key}`);
  return input;
};

describe("ProviderEditorPage: create", () => {
  it("renders the type cards and one section per form section, and chooses no type", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/new" });
    expect(await view.findByRole("radio", { name: /GitHub/ })).toBeTruthy();
    for (const type of view.getAllByRole("radio")) {
      expect(type.getAttribute("aria-checked")).toBe("false");
    }
    expect(view.queryByText("Repository")).toBeNull();
    // Save asks for the choice instead of doing nothing.
    fireEvent.click(view.getByRole("button", { name: "Create provider" }));
    expect(await view.findByRole("button", { name: "Choose a provider type" })).toBeTruthy();
    expect(mutationCalls(view, "createProvider")).toHaveLength(0);

    fireEvent.click(view.getByRole("radio", { name: /GitHub/ }));
    for (const title of ["Provider type", "Repository", "Access", "Sync"]) {
      expect(view.getAllByText(title).length).toBeGreaterThan(0);
    }
  });

  it("lists a missing target as a blocker and Save jumps instead of saving", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/new" });
    fireEvent.click(await view.findByRole("radio", { name: /GitHub/ }));
    // Untouched: no blocker yet. Save lists it and creates nothing.
    expect(view.queryAllByText("Enter a target.")).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "Create provider" }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(view.getAllByText("Enter a target.").length).toBeGreaterThan(0);
    expect(mutationCalls(view, "createProvider")).toHaveLength(0);
  });

  it("creates the provider with the picked type and returns to the providers list", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/new" });
    fireEvent.click(await view.findByRole("radio", { name: /GitHub/ }));
    typeInto(field(view, "target"), "acme/infra");
    await waitFor(() => expect(view.queryByText("Enter a target.")).toBeNull());
    fireEvent.click(view.getByRole("button", { name: "Create provider" }));
    await view.findByText("Providers list");
    const [call] = mutationCalls(view, "createProvider");
    expect(call?.input).toMatchObject({
      type: "github",
      config: { target: "acme/infra", pathPattern: ".checkstack/**/*.yaml", syncInterval: 300, deletionPolicy: "orphan" },
    });
  });
});

describe("ProviderEditorPage: a link that names the type", () => {
  it("chooses that type", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/new?type=gitlab" });
    const gitlab = await view.findByRole("radio", { name: /GitLab/ });
    expect(gitlab.getAttribute("aria-checked")).toBe("true");
    expect(field(view, "target")).toBeTruthy();
  });

  it("ignores a type that is not installed", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/new?type=nope" });
    const gitlab = await view.findByRole("radio", { name: /GitLab/ });
    expect(gitlab.getAttribute("aria-checked")).toBe("false");
  });
});

describe("ProviderEditorPage: edit", () => {
  it("seeds the stored provider, locks the type and saves the change", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/p1" });
    await waitFor(() => expect(field(view, "target").value).toBe("acme/platform"));
    expect(view.getByRole("radio", { name: /GitLab/ }).hasAttribute("disabled")).toBe(true);
    typeInto(field(view, "target"), "acme/other");
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await view.findByText("Providers list");
    const [call] = mutationCalls(view, "updateProvider");
    expect(call?.input).toMatchObject({ id: "p1", config: { target: "acme/other" } });
    // The stored token is kept: a blank token is not sent.
    expect((call?.input as { config: Record<string, unknown> }).config.authToken).toBeUndefined();
  });

  it("says when the provider does not exist", async () => {
    const view = await renderEditor({ start: "/settings/gitops/provider/missing" });
    expect(await view.findByText("Provider not found")).toBeTruthy();
  });
});
