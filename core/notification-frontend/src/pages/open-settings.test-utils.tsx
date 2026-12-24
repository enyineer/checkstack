import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import { SETTINGS_ROOT_PATH } from "@checkstack/common";
import {
  renderPlugin,
  type RenderPluginOptions,
  type RenderPluginResult,
} from "@checkstack/test-utils-frontend";
import { NotificationSettingsPage } from "./NotificationSettingsPage";

type Shell = ComponentType<{ children: ReactNode }>;

/** Goes to an address the way a link does, then shows what is there. */
function OpenAt({ path, shell: SettingsShell }: { path: string; shell: Shell }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    // `navigate` is a new function after every move: go there only once.
    if (opened) return;
    void navigate(path);
    setOpened(true);
  }, [navigate, opened, path]);
  return (
    <>
      <output data-testid="address">{`${location.pathname}${location.search}`}</output>
      {opened && location.pathname.startsWith(SETTINGS_ROOT_PATH) && (
        <SettingsShell>
          <NotificationSettingsPage />
        </SettingsShell>
      )}
    </>
  );
}

/**
 * Opens the personal notification settings at a full address, inside the
 * settings shell. The shell is handed in: it belongs to a package this one
 * does not depend on. `address()` says where the person ended up.
 */
export async function openNotificationSettings({
  path,
  shell,
  apis,
  as,
}: { path: string; shell: Shell } & Pick<RenderPluginOptions, "apis" | "as">): Promise<
  RenderPluginResult & { address: () => string }
> {
  const view = await renderPlugin({ ui: <OpenAt path={path} shell={shell} />, apis, as });
  return {
    ...view,
    address: () => view.getByTestId("address").textContent ?? "",
  };
}
