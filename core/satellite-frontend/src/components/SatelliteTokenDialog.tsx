import React, { useState } from "react";
import { APP_DOC_SLUGS, docsPath, type AppDocSlug } from "@checkstack/common";
import { useRuntimeConfig } from "@checkstack/frontend-api";
import {
  Disclosure,
  FormRow,
  InlineCode,
  Input,
  Label,
  linkClass,
  SegmentedControl,
  ShownOnceDialog,
} from "@checkstack/ui";
import {
  buildSatelliteDeployCommand,
  coreUrlProblem,
  isLoopbackUrl,
  SATELLITE_IMAGE_CHOICES,
  type SatelliteImageVariant,
} from "../lib/deploy-command";

/** What a satellite signs in with. The token exists in plain text only here. */
export interface SatelliteCredentials {
  clientId: string;
  token: string;
  /** Tag of the image that fits this server. */
  imageTag: string;
}

const DocLink: React.FC<{ slug: AppDocSlug; children: React.ReactNode }> = ({ slug, children }) => (
  // sentence-link: follows an explanation
  <a href={docsPath({ slug })} target="_blank" rel="noreferrer" className={linkClass}>
    {children}
  </a>
);

/**
 * The token of a new satellite, or the one that replaces an old token, with
 * the full command that starts the satellite. Both cases build the command the
 * same way; after a replacement it also removes the old container.
 */
export const SatelliteTokenDialog: React.FC<
  SatelliteCredentials & {
    /** The token replaces an older one, so a container may already run. */
    replaced?: boolean;
    onClose: () => void;
  }
> = ({ clientId, token, imageTag, replaced = false, onClose }) => {
  const { baseUrl } = useRuntimeConfig();
  const [variant, setVariant] = useState<SatelliteImageVariant>("standard");
  const [coreUrl, setCoreUrl] = useState(baseUrl);
  const urlProblem = coreUrlProblem({ url: coreUrl });
  const choice = SATELLITE_IMAGE_CHOICES.find(({ value }) => value === variant);

  const command = buildSatelliteDeployCommand({
    variant,
    imageTag,
    coreUrl,
    clientId,
    token,
    replacesContainer: replaced,
  });
  const note = (
    <div className="grid gap-2 text-sm text-muted-foreground">
      {replaced && (
        <p>
          It removes the old container first. Add options you set yourself
          again. If you start the satellite another way, set{" "}
          <InlineCode>CHECKSTACK_SATELLITE_TOKEN</InlineCode> to the new
          token and restart it.
        </p>
      )}
      <Disclosure label="Why these options?">
        <p className="pt-1">
          A satellite runs your scripts locked away from the rest of the
          machine. Docker blocks that by default, so the first line saves a
          small settings file and the two{" "}
          <InlineCode>--security-opt</InlineCode> options use it. Without
          them the satellite refuses to run script checks. If you cannot
          keep the file on the machine, use{" "}
          <InlineCode>--security-opt seccomp=unconfined</InlineCode>{" "}
          instead.{" "}
          <DocLink slug={APP_DOC_SLUGS.scriptSandbox}>Learn more</DocLink>
        </p>
      </Disclosure>
    </div>
  );

  return (
    <ShownOnceDialog
      open
      onOpenChange={onClose}
      noun="satellite token"
      value={token}
      hint={
        replaced
          ? "The old one no longer works. Run the command below on the machine of the satellite (needs Docker). It shows as Online here within a minute."
          : "Run the command below on the other machine (needs Docker). The satellite shows as Online here within a minute."
      }
      details={[{ label: "Client ID", value: clientId }]}
      // Without a usable address there is no command: a broken one is never copied.
      {...(urlProblem === undefined
        ? { command: { label: "Command", code: command, note } }
        : {})}
    >
      <FormRow
        label="Address of Checkstack"
        htmlFor="satellite-core-url"
        hint={
          isLoopbackUrl({ url: coreUrl })
            ? "This address works only on this computer. Enter the one the other machine uses."
            : "The satellite connects to it. Change it if that network reaches Checkstack at another address."
        }
        error={urlProblem}
      >
        <Input
          id="satellite-core-url"
          type="url"
          value={coreUrl}
          onChange={(event) => setCoreUrl(event.target.value)}
          aria-invalid={urlProblem ? true : undefined}
        />
      </FormRow>
      <div className="grid min-w-0 gap-1.5">
        <Label>Image</Label>
        <SegmentedControl
          className="justify-self-start"
          ariaLabel="Satellite image"
          size="sm"
          value={variant}
          options={SATELLITE_IMAGE_CHOICES.map(({ value, label }) => ({ value, label }))}
          onValueChange={setVariant}
        />
        <p className="text-xs text-muted-foreground" data-testid="sat-image-description">
          {choice?.description}{" "}
          <DocLink slug={APP_DOC_SLUGS.satelliteImages}>Which image do I need?</DocLink>
        </p>
      </div>
    </ShownOnceDialog>
  );
};
