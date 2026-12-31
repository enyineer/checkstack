import { NO_TEAM_GRANTS } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  ApiProvider,
  ApiRegistryBuilder,
  accessApiRef,
  type AccessApi,
} from "@checkstack/frontend-api";
import { PlaceholderApiBoundary, placeholderApi } from "@checkstack/frontend-api/host";
import { SignalProvider } from "@checkstack/signal-frontend";

/**
 * Regression: every page load logged "WebSocket connection to
 * '.../api/signals/ws' failed: WebSocket is closed before the connection is
 * established" plus "SignalProvider: WebSocket error", and opened two signals
 * sockets. StrictMode's dev mount/unmount/mount closed the first socket
 * mid-handshake. The provider sits above the PlaceholderApiBoundary (see
 * scripts/placeholder-api-boundary.test.ts), so the AccessApi swap does not
 * reopen it either.
 */

/** Records every socket the provider opens; the handshake never finishes on its own. */
class RecordingSocket extends EventTarget {
  static instances: RecordingSocket[] = [];
  readyState = 0;
  closeCalls = 0;
  constructor(readonly url: string) {
    super();
    RecordingSocket.instances.push(this);
  }
  close() {
    this.closeCalls += 1;
    // What the browser does for a socket closed during its handshake.
    if (this.readyState === 0) this.dispatchEvent(new Event("error"));
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code: 1006 }));
  }
}

const originalWebSocket = globalThis.WebSocket;

beforeEach(() => {
  RecordingSocket.instances = [];
  globalThis.WebSocket = RecordingSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  cleanup();
  globalThis.WebSocket = originalWebSocket;
});

const allowed = () => ({ loading: false, allowed: true });
function accessApi({ placeholder }: { placeholder: boolean }): AccessApi {
  const api: AccessApi = {
    useAccess: allowed,
    useCanAccessType: allowed,
    useSurfaceAccess: allowed,
    useUsableAccess: allowed,
    useGateAccess: allowed,
    useGatePrincipal: () => ({
      loading: false,
      principal: {
        isAuthenticated: true,
        accessRules: ["*"],
        isInAnyTeam: true,
        managesAnyTeam: true,
        teamGrants: NO_TEAM_GRANTS,
      },
    }),
    useResourceAccess: () => ({
      loading: false,
      hasGlobal: true,
      canAccess: () => true,
    }),
    useIsAuthenticated: () => ({ loading: false, isAuthenticated: true }),
    useProcedureAccess: allowed,
  };
  return placeholder ? placeholderApi(api) : api;
}

/** The provider order of App.tsx around the boundary. */
function Shell({ placeholder }: { placeholder: boolean }) {
  const registry = new ApiRegistryBuilder()
    .register(accessApiRef, accessApi({ placeholder }))
    .build();
  return (
    <StrictMode>
      <ApiProvider registry={registry}>
        <SignalProvider backendUrl="http://backend.test">
          <PlaceholderApiBoundary>
            <p>app</p>
          </PlaceholderApiBoundary>
        </SignalProvider>
      </ApiProvider>
    </StrictMode>
  );
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("signals socket on page load", () => {
  it("opens exactly one socket and logs no error across StrictMode and the AccessApi swap", async () => {
    const errors = spyOn(console, "error");
    const view = render(<Shell placeholder />);
    act(() => {
      view.rerender(<Shell placeholder={false} />);
    });
    await act(tick);

    expect(RecordingSocket.instances.map((socket) => socket.url)).toEqual([
      "ws://backend.test/api/signals/ws",
    ]);
    expect(RecordingSocket.instances[0].closeCalls).toBe(0);
    const socketErrors = errors.mock.calls.filter((call) =>
      String(call[0]).includes("SignalProvider"),
    );
    errors.mockRestore();
    expect(socketErrors).toEqual([]);
  });
});
