import React, { useRef, useState } from "react";
import { AlertTriangle, Upload } from "lucide-react";
import {
  ActionIcon,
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
  FactList,
  Disclosure,
  formatDate,
  Panel,
  Subheading,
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

/** How long a certificate is valid: a plain line, or a badge when it needs attention. */
function Validity({ info }: { info: CertificateInfo }): React.ReactElement {
  const validity = validityLabel({ info });
  return validity.tone === "ok" ? (
    <p className="text-sm text-muted-foreground">{validity.text}</p>
  ) : (
    <Badge variant="destructive">
      <AlertTriangle className="mr-1 h-3 w-3" aria-hidden />
      {validity.text}
    </Badge>
  );
}

/**
 * A certificate: how long it is valid, with who it belongs to and who issued it
 * behind "Details". Before it is trusted (`toCompare`) the fingerprint stays in
 * view, because the administrator compares it.
 */
function CertificateFacts({
  info,
  toCompare = false,
}: {
  info: CertificateInfo;
  toCompare?: boolean;
}): React.ReactElement {
  const fingerprint = {
    label: "Fingerprint",
    value: (
      <span className="[overflow-wrap:anywhere] font-mono text-xs">
        {info.fingerprint256}
      </span>
    ),
  };
  return (
    <div className="space-y-2">
      <Validity info={info} />
      {toCompare && <FactList labelWidth="7rem" facts={[fingerprint]} />}
      <Disclosure label="Details" className="text-sm">
        <FactList
          className="mt-1"
          labelWidth="7rem"
          facts={[
            { label: "Belongs to", value: info.subject },
            {
              label: "Issued by",
              value: info.selfSigned ? "Itself (self-signed)" : info.issuer,
            },
            { label: "Valid from", value: formatDate(info.notBefore) },
            ...(toCompare ? [] : [fingerprint]),
          ]}
        />
      </Disclosure>
    </div>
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
    const ok = await confirm.confirmAction({
      action: "stopTrusting",
      name: certificate.name,
      effect:
        "Checkstack can no longer connect to servers that need this certificate, until you add it again.",
    });
    if (ok) await onSave(stored.filter((entry) => entry.id !== certificate.id));
  };

  return (
    <SettingsSection
      id="certificates"
      title="Trusted certificates"
      description="Certificates Checkstack trusts in addition to the usual public ones. Add the one of your company if its network inspects encrypted traffic, or if an internal server uses it."
    >
      <div className="space-y-5">
        {(attention.expired > 0 || attention.expiringSoon > 0) && (
          <Alert tone="warning">
            <AlertIcon>
              <AlertTriangle className="h-4 w-4" aria-hidden />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>Certificates need attention</AlertTitle>
              <AlertDescription>
                {attention.expired > 0 &&
                  `${certificateCountLabel({ count: attention.expired })} expired or not valid yet. `}
                {attention.expiringSoon > 0 &&
                  `${certificateCountLabel({ count: attention.expiringSoon })} ${attention.expiringSoon === 1 ? "expires" : "expire"} within 30 days. `}
                Replace each one before connections fail.
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}

        {stored.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No extra certificates. Only the usual public ones are trusted.
          </p>
        ) : (
          <ul className="space-y-3">
            {stored.map((certificate) => {
              const entry = infoById.get(certificate.id);
              return (
                <Panel as="li" key={certificate.id}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <Subheading className="min-w-0 break-words">
                      {certificate.name}
                    </Subheading>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={saving}
                      aria-label={`Remove ${certificate.name}`}
                      onClick={() => void remove(certificate)}
                    >
                      <ActionIcon kind="remove" className="mr-1 size-4" />
                      Remove
                    </Button>
                  </div>
                  {entry?.info ? (
                    <CertificateFacts info={entry.info} />
                  ) : (
                    <FormError>
                      {entry?.error ?? "Loading certificate details."}
                    </FormError>
                  )}
                </Panel>
              );
            })}
          </ul>
        )}

        <Panel className="space-y-3">
          <Subheading>Add a certificate</Subheading>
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
                  <CertificateFacts info={entry.info} toCompare />
                  {!entry.info.isCa && (
                    <p className="text-sm text-status-degraded-text">
                      This certificate belongs to one server, so trusting it only
                      helps for that server. You usually want the root
                      certificate of your company.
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
        </Panel>

        <div className="space-y-2 text-sm text-muted-foreground">
          <p>A change applies within seconds, without a restart.</p>
          <Disclosure label="Software that does not use these certificates">
            <p className="mt-1">
              Scripts and package installs start their own programs. Give them
              the certificates with the environment variable
              NODE_EXTRA_CA_CERTS: set it on the server to the path of a PEM
              file.
            </p>
          </Disclosure>
        </div>
      </div>
    </SettingsSection>
  );
}
