import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { SystemsPage } from "./components/systems/SystemsPage";
import { EnvironmentsTab } from "./components/manage/EnvironmentsTab";
import { GroupsTab } from "./components/manage/GroupsTab";

afterEach(() => cleanup());

/**
 * An empty catalog list offers its "create" call to action ONCE: the empty
 * state carries it and the header does not repeat it.
 */
describe("empty catalog lists offer Add once", () => {
  it("Systems page", async () => {
    const view = await renderPlugin({
      ui: <SystemsPage />,
      as: adminPersona(),
      apis: [
        mockApi(CatalogApi, {
          getEntities: async () => ({ systems: [], groups: [] }),
        }),
      ],
    });
    await view.findByText("No systems yet");
    expect(view.getAllByRole("link", { name: "New system" })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });

  it("Systems > Groups tab", async () => {
    const view = await renderPlugin({
      ui: (
        <GroupsTab
          groups={[]}
          orderedGroups={[]}
          isFiltered={false}
          totalCount={0}
          allSystems={[]}
          onAddGroup={() => {}}
          onEditGroup={() => {}}
          onDeleteGroup={() => {}}
          onBulkDeleteGroups={() => {}}
          onReorderGroups={() => {}}
          onAddManyToGroups={() => {}}
          onAddToGroup={() => {}}
          onRemoveFromGroup={() => {}}
          onClearFilters={() => {}}
        />
      ),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, {})],
    });
    await view.findByText("No groups yet");
    expect(view.getAllByRole("button", { name: /New group/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });

  it("Systems > Environments tab", async () => {
    const view = await renderPlugin({
      ui: (
        <EnvironmentsTab
          environments={[]}
          totalCount={0}
          allSystems={[]}
          onAddSystemToEnvironment={() => {}}
          onRemoveSystemFromEnvironment={() => {}}
          onAttachSystemToEnvironments={() => {}}
          onAddEnvironment={() => {}}
          onEditEnvironment={() => {}}
          onCloneEnvironment={() => {}}
          onDeleteEnvironment={() => {}}
          onBulkDeleteEnvironments={() => {}}
          onClearFilters={() => {}}
        />
      ),
      as: adminPersona(),
      apis: [mockApi(CatalogApi, {})],
    });
    await view.findByText("No environments yet");
    expect(
      view.getAllByRole("button", { name: /New environment/ }),
    ).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });
});
