import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React, { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  typeInto,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { isSecretClearSentinel } from "@checkstack/common";
import type { OutboundProxySettings } from "@checkstack/outbound-proxy-common";
import { ProxySection } from "./ProxySection";

afterEach(() => cleanup());

type Patch = Pick<OutboundProxySettings, "proxyUrl" | "noProxy">;

/** The section over a server that keeps the proxy URL and never returns it. */
function Harness({
  stored,
  sent,
}: {
  stored: Patch;
  sent: Patch[];
}): React.ReactElement {
  const [server, setServer] = useState(stored);
  return (
    <ProxySection
      value={{
        ...(server.noProxy === undefined ? {} : { noProxy: server.noProxy }),
        storedSecretFields: server.proxyUrl ? ["proxyUrl"] : [],
      }}
      saving={false}
      onSave={async (patch) => {
        sent.push(patch);
        setServer((current) => ({
          noProxy: patch.noProxy ?? current.noProxy,
          proxyUrl: isSecretClearSentinel(patch.proxyUrl)
            ? undefined
            : patch.proxyUrl || current.proxyUrl,
        }));
      }}
    />
  );
}

let view: ReturnType<typeof render>;
const save = () =>
  fireEvent.click(view.getByRole("button", { name: "Save changes" }));
const settled = () =>
  waitFor(() =>
    expect(view.queryByRole("button", { name: "No changes" })).not.toBeNull(),
  );

describe("ProxySection", () => {
  it("shows a saved proxy as stored and drops the typed address", async () => {
    const sent: Patch[] = [];
    view = render(<Harness stored={{}} sent={sent} />);
    expect(view.queryByRole("button", { name: "Clear" })).toBeNull();
    typeInto({
      element: view.getByLabelText(/Proxy URL/),
      value: "http://user:pw@proxy.test:3128",
    });
    save();
    await settled();
    expect(sent[0]!.proxyUrl).toBe("http://user:pw@proxy.test:3128");
    for (const input of view.container.querySelectorAll("input")) {
      expect(input.value).not.toContain("pw@");
    }
    expect(view.queryByRole("button", { name: "Clear" })).not.toBeNull();
  });

  it("removes a stored proxy", async () => {
    const sent: Patch[] = [];
    view = render(
      <Harness stored={{ proxyUrl: "http://proxy.test:3128" }} sent={sent} />,
    );
    fireEvent.click(view.getByRole("button", { name: "Clear" }));
    save();
    await settled();
    expect(isSecretClearSentinel(sent[0]!.proxyUrl)).toBe(true);
    expect(view.queryByRole("button", { name: "Clear" })).toBeNull();
  });

  it("empties the bypass list", async () => {
    const sent: Patch[] = [];
    view = render(<Harness stored={{ noProxy: "localhost" }} sent={sent} />);
    typeInto({ element: view.getByLabelText(/Bypass proxy for/), value: "" });
    save();
    await settled();
    expect(sent[0]!.noProxy).toBe("");
  });
});
