import React, { useId, useState } from "react";
import {
  Button,
  CopyableValue,
  FormRow,
  Input,
  Panel,
  StatusBadge,
  cn,
  linkClass,
  useConfirm,
} from "@checkstack/ui";
import { usePluginClient } from "@checkstack/frontend-api";
import { APP_DOC_SLUGS, docsPath, doneText } from "@checkstack/common";
import { StatusPageApi, type CustomDomainInfo } from "@checkstack/status-page-common";

/** Docs how-to for the full custom-domain + TLS walkthrough. */
const CUSTOM_DOMAIN_DOCS = docsPath({ slug: APP_DOC_SLUGS.customDomain });

/**
 * The page's own domain. Not part of the draft: setting, verifying and removing
 * a domain work at once on the saved page. A domain only leads to the page once
 * it is BOTH verified (DNS TXT) AND the page is published; the backend enforces
 * that, this only guides through it.
 */
export const CustomDomainSection: React.FC<{
  pageId: string;
  published: boolean;
  customDomain: CustomDomainInfo | null;
}> = ({ pageId, published, customDomain }) => {
  const client = usePluginClient(StatusPageApi);
  const [input, setInput] = useState(customDomain?.domain ?? "");
  const inputId = useId();
  const confirm = useConfirm();
  const setMutation = client.setCustomDomain.useMutation({
    toast: {
      ok: "Domain saved. Add the DNS TXT record, then verify.",
      fail: "Could not save the domain",
    },
  });
  const verifyMutation = client.verifyCustomDomain.useMutation({
    toast: { ok: "Domain verified.", fail: "Could not verify the domain" },
  });
  const removeMutation = client.removeCustomDomain.useMutation({
    toast: { ok: doneText({ thing: "Custom domain", done: "removed" }), fail: "Could not remove the domain" },
    onSuccess: () => {
      setInput("");
    },
  });
  const busy =
    setMutation.isPending ||
    verifyMutation.isPending ||
    removeMutation.isPending;

  const trimmed = input.trim();
  const unchanged = trimmed === (customDomain?.domain ?? "");

  const onSet = () => setMutation.mutate({ id: pageId, domain: trimmed });
  const onVerify = () => verifyMutation.mutate({ id: pageId });
  const performRemove = () => removeMutation.mutate({ id: pageId });
  const onRemove = async () => {
    // A verified domain may be serving real visitors; confirm before pulling
    // it. An unverified domain serves nothing, so remove it without a prompt.
    if (customDomain?.verified) {
      const confirmed = await confirm.confirmAction({
        action: "remove",
        type: "domain",
        name: customDomain.domain,
        effect: "Visitors can no longer open the page at this address.",
      });
      if (!confirmed) return;
    }
    performRemove();
  };

  return (
    <div className="space-y-4">
      <FormRow
        label="Domain"
        htmlFor={inputId}
        hint={
          <>
            Visitors on this domain only ever see the status page.{" "}
            <a
              href={CUSTOM_DOMAIN_DOCS}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              Setup guide
            </a>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={inputId}
            className="min-w-0 flex-1 basis-48"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="status.example.com"
            disabled={busy}
          />
          <Button
            variant="secondary"
            onClick={onSet}
            disabled={busy || trimmed.length === 0 || unchanged}
          >
            Set domain
          </Button>
        </div>
      </FormRow>

      {customDomain && (
        <div className="space-y-3">
          <StatusBadge
            status={customDomain.verified ? "up" : "degraded"}
            size="sm"
            label={customDomain.verified ? "Verified" : "Not verified yet"}
          />
          {!customDomain.verified && (
            <Panel surface="inset" className="space-y-2 text-xs">
              <p className="text-muted-foreground">
                Add this DNS <strong>TXT</strong> record, then click Verify. It
                can take a few minutes until the record can be seen.
              </p>
              <div className="space-y-1.5">
                <div className="text-muted-foreground">Name</div>
                <CopyableValue
                  noun="Record name"
                  value={customDomain.verification.recordName}
                />
                <div className="text-muted-foreground">Value</div>
                <CopyableValue
                  noun="Record value"
                  value={customDomain.verification.recordValue}
                />
              </div>
              <p className="text-muted-foreground">
                Then point <code>{customDomain.domain}</code> at this Checkstack
                server (CNAME or A record) and set up its TLS certificate in
                front of it.
              </p>
            </Panel>
          )}
          {customDomain.verified &&
            (published ? (
              <p className="text-sm text-muted-foreground">
                Live at{" "}
                <a
                  href={`https://${customDomain.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(linkClass, "font-medium [overflow-wrap:anywhere]")}
                >
                  https://{customDomain.domain}
                </a>
                .
              </p>
            ) : (
              <p className="text-sm text-warning">
                Publish the page to make https://{customDomain.domain} go live.
              </p>
            ))}
          <div className="flex gap-2">
            {!customDomain.verified && (
              <Button size="sm" onClick={onVerify} disabled={busy}>
                Verify
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void onRemove()}
              disabled={busy}
            >
              Remove
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
