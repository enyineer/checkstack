import React, { useRef, useState } from "react";
import { AlertTriangle, Trash2, Upload } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Badge,
  Button,
  FormError,
  FormRow,
  Input,
  SettingsSection,
  Textarea,
  useConfirm,
} from "@checkstack/ui";
import type {
  CertificateInfo,
  DescribedCertificate,
  InspectCertificatesResult,
  TrustedCertificate,
} from "@checkstack/outbound-proxy-common";
import {
  certificateCountLabel,
  certificatesNeedingAttention,
  newItemId,
  suggestedCertificateName,
  validityLabel,
} from "../outbound-network.logic";

type Inspected = Extract<
  InspectCertificatesResult,
  { ok: true }
>["certificates"];

/** One certificate's facts: subject, issuer, fingerprint, validity. */
function CertificateFacts({
  info,
}: {
  info: CertificateInfo;
}): React.ReactElement {
  const validity = validityLabel({ info });
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[7rem_1fr]">
      <dt className="text-muted-foreground">Subject</dt>
      <dd className="break-words">{info.subject}</dd>
      <dt className="text-muted-foreground">Issuer</dt>
      <dd className="break-words">
        {info.selfSigned ? "Itself (self-signed)" : info.issuer}
      </dd>
      <dt className="text-muted-foreground">Fingerprint</dt>
      <dd className="break-all font-mono text-xs">{info.fingerprint256}</dd>
      <dt className="text-muted-foreground">Validity</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <span>
          {info.notBefore.slice(0, 10)} to {info.notAfter.slice(0, 10)}
        </span>
        {/* The dates above already say it; the badge only warns. */}
        {validity.tone !== "ok" && (
          <Badge variant="destructive">
            <AlertTriangle className="mr-1 h-3 w-3" aria-hidden />
            {validity.text}
          </Badge>
        )}
      </dd>
    </dl>
  );
}

/**
 * Trusted certificates: add (paste or upload) and remove individual
 * certificates, see subject, issuer, fingerprint and validity, and get warned
 * about expired or soon-expiring ones. Public data only: a pasted private key
 * is refused before anything is stored.
 */
export function CertificatesSection({
  stored,
  described,
  saving,
  inspect,
  onSave,
}: {
  stored: readonly TrustedCertificate[];
  described: readonly DescribedCertificate[];
  saving: boolean;
  inspect: (pem: string) => Promise<InspectCertificatesResult>;
  onSave: (next: TrustedCertificate[]) => Promise<unknown>;
}): React.ReactElement {
  const confirm = useConfirm();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] =
    useState<{ pem: string; info: CertificateInfo; name: string }[]>();
  const infoById = new Map(described.map((entry) => [entry.id, entry]));
  const attention = certificatesNeedingAttention({
    infos: described.map((entry) => entry.info),
  });
  const known = new Set(described.map((entry) => entry.info?.fingerprint256));

  const check = async (pem: string) => {
    setChecking(true);
    setProblem(undefined);
    setPending(undefined);
    try {
      const result = await inspect(pem);
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      const fresh: Inspected = result.certificates.filter(
        (entry) => !known.has(entry.info.fingerprint256),
      );
      if (fresh.length === 0) {
        setProblem("These certificates are already trusted.");
        return;
      }
      setPending(
        fresh.map((entry) => ({
          ...entry,
          name: suggestedCertificateName({ subject: entry.info.subject }),
        })),
      );
    } finally {
      setChecking(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (file === undefined) return;
    if (file.size > 400_000) {
      setProblem(
        "That file is too large for a certificate bundle (limit 400 kB).",
      );
      return;
    }
    const content = await file.text();
    setText(content);
    await check(content);
    if (fileInput.current) fileInput.current.value = "";
  };

  const trustPending = async () => {
    if (pending === undefined) return;
    await onSave([
      ...stored,
      ...pending.map((entry) => ({
        id: newItemId(),
        name: entry.name.trim() === "" ? "Certificate" : entry.name.trim(),
        pem: entry.pem,
      })),
    ]);
    setPending(undefined);
    setText("");
  };

  const remove = async (certificate: TrustedCertificate) => {
    const ok = await confirm({
      title: `Stop trusting "${certificate.name}"?`,
      description:
        "Outbound connections that rely on this certificate will fail with an untrusted-certificate error until it is added again.",
      confirmLabel: "Stop trusting",
    });
    if (ok) await onSave(stored.filter((entry) => entry.id !== certificate.id));
  };

  return (
    <SettingsSection
      id="certificates"
      title="Trusted certificates"
      description="Extra root certificates trusted for outbound TLS: downloads, integrations, notification channels, AI providers, sign-in metadata, GitOps, update checks and usage reports. They are added to the system roots."
    >
      <div className="space-y-5">
        {(attention.expired > 0 || attention.expiringSoon > 0) && (
          <Alert variant="warning">
            <AlertIcon>
              <AlertTriangle className="h-4 w-4" aria-hidden />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>Certificates need attention</AlertTitle>
              <AlertDescription>
                {attention.expired > 0 &&
                  `${attention.expired} expired or not yet valid. `}
                {attention.expiringSoon > 0 &&
                  `${attention.expiringSoon} expire within 30 days. `}
                Replace them before connections start failing.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}

        {stored.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No extra certificates. Only the system certificate authorities are
            trusted.
          </p>
        ) : (
          <ul className="space-y-3">
            {stored.map((certificate) => {
              const entry = infoById.get(certificate.id);
              return (
                <li
                  key={certificate.id}
                  className="rounded-md border border-border bg-card p-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="min-w-0 break-words text-sm font-semibold">
                      {certificate.name}
                    </h3>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={saving}
                      aria-label={`Remove ${certificate.name}`}
                      onClick={() => void remove(certificate)}
                    >
                      <Trash2 className="mr-1 h-4 w-4" aria-hidden />
                      Remove
                    </Button>
                  </div>
                  {entry?.info ? (
                    <CertificateFacts info={entry.info} />
                  ) : (
                    <p className="text-sm text-status-down-text">
                      {entry?.error ?? "Loading certificate details."}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="space-y-3 rounded-md border border-border bg-card p-3">
          <h3 className="text-sm font-semibold">Add a certificate</h3>
          <FormRow
            label="Certificate (PEM)"
            htmlFor="trusted-cert-pem"
            hint="Paste one or more certificates, or upload a .pem, .crt or .cer file. Public certificates only: never paste a private key."
          >
            <Textarea
              id="trusted-cert-pem"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setProblem(undefined);
                setPending(undefined);
              }}
              rows={5}
              spellCheck={false}
              className="font-mono text-xs"
              placeholder={
                "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
              }
            />
          </FormRow>
          <FormError>{problem}</FormError>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={checking || text.trim() === ""}
              onClick={() => void check(text)}
            >
              Check certificate
            </Button>
            <Button
              variant="secondary"
              disabled={checking}
              onClick={() => fileInput.current?.click()}
            >
              <Upload className="mr-1 h-4 w-4" aria-hidden />
              Upload a file
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".pem,.crt,.cer,.txt,application/x-pem-file,application/x-x509-ca-cert"
              className="sr-only"
              tabIndex={-1}
              aria-label="Certificate file"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </div>

          {pending && (
            <div className="space-y-3 border-t border-border pt-3">
              <p className="text-sm">
                Found {certificateCountLabel({ count: pending.length })}. Check
                that the fingerprint matches what your IT team published, then
                trust {pending.length === 1 ? "it" : "them"}.
              </p>
              {pending.map((entry, index) => (
                <div
                  key={entry.info.fingerprint256}
                  className="space-y-2 rounded-md bg-inset p-3"
                >
                  <FormRow label="Name" htmlFor={`trusted-cert-name-${index}`}>
                    <Input
                      id={`trusted-cert-name-${index}`}
                      value={entry.name}
                      maxLength={100}
                      onChange={(event) =>
                        setPending(
                          pending.map((item, i) =>
                            i === index
                              ? { ...item, name: event.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormRow>
                  <CertificateFacts info={entry.info} />
                  {!entry.info.isCa && (
                    <p className="text-sm text-status-degraded-text">
                      This is not a certificate authority (a leaf certificate).
                      Trusting it only works for that one server; a root CA is
                      usually what you want.
                    </p>
                  )}
                </div>
              ))}
              <Button disabled={saving} onClick={() => void trustPending()}>
                Trust{" "}
                {pending.length === 1
                  ? "this certificate"
                  : `these ${certificateCountLabel({ count: pending.length })}`}
              </Button>
            </div>
          )}
        </div>

        <p className="text-sm text-muted-foreground">
          Applies to connections made through the platform and takes effect on
          every instance within seconds, without a restart. Software that does
          not go through the platform (a package manager, a scripts runtime)
          reads the NODE_EXTRA_CA_CERTS environment variable instead: set it to
          a PEM file path on the host or container.
        </p>
      </div>
    </SettingsSection>
  );
}
