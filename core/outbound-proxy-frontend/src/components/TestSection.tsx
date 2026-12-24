import React, { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import {
  Badge,
  Disclosure,
  Button,
  FormRow,
  Input,
  SettingsSection,
  FormGrid,
  Panel,
  Subheading,
} from "@checkstack/ui";
import type {
  TestDownloadResult,
  TlsTestResult,
} from "@checkstack/outbound-proxy-common";
import { suggestedCertificateName, validityLabel } from "../outbound-network.logic";
import { PlanSummary, ProbeList } from "./ProbeList";

/**
 * Test a download URL (the effective URL chain with a HEAD probe of each URL,
 * through the proxy and trusted certificates) and test TLS to a host (which
 * certificate chain it presents and whether it validates with the current
 * trust set).
 */
export function TestSection({
  testDownload,
  testTls,
}: {
  testDownload: (url: string) => Promise<TestDownloadResult>;
  testTls: (input: { host: string; port: number }) => Promise<TlsTestResult>;
}): React.ReactElement {
  const [url, setUrl] = useState("");
  const [download, setDownload] = useState<TestDownloadResult>();
  const [busy, setBusy] = useState<"download" | "tls">();
  const [host, setHost] = useState("");
  const [port, setPort] = useState("443");
  const [tls, setTls] = useState<TlsTestResult>();
  const portNumber = Number(port);
  const portValid =
    Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65_535;

  return (
    <SettingsSection
      id="test"
      title="Test a connection"
      description="Check with the settings saved above whether a download works, and whether a server's certificate is trusted."
    >
      <div className="space-y-6">
        <div className="space-y-3">
          <FormRow label="Download address" htmlFor="test-download-url">
            <Input
              id="test-download-url"
              value={url}
              inputMode="url"
              placeholder="https://github.com/org/repo/releases/download/v1/file.bin"
              onChange={(event) => setUrl(event.target.value)}
            />
          </FormRow>
          <Button
            variant="secondary"
            disabled={url.trim() === "" || busy !== undefined}
            onClick={() => {
              setBusy("download");
              testDownload(url.trim())
                .then(setDownload)
                .catch(() => {})
                .finally(() => setBusy(undefined));
            }}
          >
            {busy === "download" ? "Testing" : "Test download"}
          </Button>
          {download && (
            <div className="space-y-3">
              <ProbeList plan={download.plan} probes={download.probes} />
              <PlanSummary plan={download.plan} />
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-border pt-5">
          <Subheading>Test a server certificate</Subheading>
          <FormGrid className="sm:grid-cols-[1fr_8rem]">
            <FormRow label="Server" htmlFor="test-tls-host">
              <Input
                id="test-tls-host"
                value={host}
                placeholder="artifactory.example.com"
                onChange={(event) => setHost(event.target.value)}
              />
            </FormRow>
            <FormRow
              label="Port"
              htmlFor="test-tls-port"
              error={portValid ? undefined : "Enter a port from 1 to 65535."}
            >
              <Input
                id="test-tls-port"
                value={port}
                inputMode="numeric"
                onChange={(event) => setPort(event.target.value)}
              />
            </FormRow>
          </FormGrid>
          <Button
            variant="secondary"
            disabled={host.trim() === "" || !portValid || busy !== undefined}
            onClick={() => {
              setBusy("tls");
              testTls({ host: host.trim(), port: portNumber })
                .then(setTls)
                .catch(() => {})
                .finally(() => setBusy(undefined));
            }}
          >
            {busy === "tls" ? "Testing" : "Test certificate"}
          </Button>
          {tls && (
            <div className="space-y-3">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {tls.validates ? (
                  <>
                    <CheckCircle2
                      className="h-4 w-4 text-status-up-text"
                      aria-hidden
                    />
                    The certificate is trusted.
                  </>
                ) : (
                  <>
                    <XCircle
                      className="h-4 w-4 text-status-down-text"
                      aria-hidden
                    />
                    {tls.chain.length > 0
                      ? "The certificate is not trusted."
                      : "The server did not show a certificate."}
                  </>
                )}
                {tls.viaProxy && (
                  <Badge variant="outline">Through the proxy</Badge>
                )}
              </p>
              {tls.hint && (
                <p className="text-sm text-muted-foreground">{tls.hint}</p>
              )}
              {tls.error && (
                <Disclosure label="What the server reported">
                  <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                    {tls.error}
                  </p>
                </Disclosure>
              )}
              <ol className="space-y-2">
                {tls.chain.map((certificate, index) => {
                  const validity = validityLabel({ info: certificate });
                  return (
                    <Panel
                      as="li"
                      key={certificate.fingerprint256}
                      className="text-sm"
                    >
                      <p className="font-medium">
                        {index === 0 ? "Server certificate" : "Issued by"}
                      </p>
                      <p className="break-words">
                        {suggestedCertificateName({
                          subject: certificate.subject,
                        })}
                      </p>
                      <p className="mt-1">
                        <Badge
                          variant={
                            validity.tone === "ok" ? "outline" : "destructive"
                          }
                        >
                          {validity.text}
                        </Badge>
                      </p>
                      <Disclosure
                        label="Details"
                        className="mt-1 text-xs text-muted-foreground"
                      >
                        <p className="break-words">{certificate.subject}</p>
                        <p className="[overflow-wrap:anywhere] font-mono">
                          {certificate.fingerprint256}
                        </p>
                      </Disclosure>
                    </Panel>
                  );
                })}
              </ol>
            </div>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}
