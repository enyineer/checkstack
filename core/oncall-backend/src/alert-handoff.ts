import { type SecretResolverService } from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import type { OnCallResolver } from "./on-call";
import type { PagingDeps } from "./paging-service";
import type {
  ScheduleProviderHandle,
  ScheduleProviderRegistry,
} from "./providers";
import type { HandoffTarget } from "./schema";
import type { OncallService } from "./service";

/**
 * Hand a page off to the external provider of the system's schedule (GoAlert,
 * PagerDuty) when the attachment names a secret with the service key. The key
 * is a CREDENTIAL: it lives in the Secrets platform, is resolved here at call
 * time and passed straight to the provider; it is never stored on a page, put
 * in a timeline event or logged. A page whose schedule is native, whose
 * provider does not declare the `alerts` capability, or whose attachment names
 * no secret is not handed off.
 */
export function createAlertHandoff({
  resolver,
  providers,
  service,
  secrets,
  logger,
  pageUrl,
}: {
  resolver: OnCallResolver;
  providers: ScheduleProviderRegistry;
  service: OncallService;
  secrets: { resolver: Pick<SecretResolverService, "resolveSecret"> };
  logger: { warn(message: string): void };
  /** Absolute link to a page in Checkstack, or `null` when the instance has no public URL. */
  pageUrl: (args: { pageId: string }) => string | null;
}): NonNullable<PagingDeps["handoff"]> {
  /** Where a page of this system is handed off to now, by its attachment. */
  async function targetOf({ systemId }: { systemId: string }): Promise<{
    target: HandoffTarget;
    provider: ScheduleProviderHandle;
    priority: string | null;
    escalationTarget: string | null;
  } | null> {
    const effective = await resolver.effectiveAttachmentForSystem({ systemId });
    if (!effective) return null;
    const provider = providers.get(effective.schedule.providerId);
    if (
      !provider ||
      provider.kind === "builtin" ||
      !provider.capabilities.alerts
    ) {
      return null;
    }
    const secretName = await service.externalServiceSecretOf({
      attachmentId: effective.attachmentId,
    });
    if (!secretName) return null;
    const settings = await service.externalAlertSettingsOf({
      attachmentId: effective.attachmentId,
    });
    return {
      target: {
        providerId: effective.schedule.providerId,
        connectionId: effective.schedule.providerConfigRef,
        secretName,
      },
      provider,
      priority: settings.priority,
      escalationTarget: settings.escalationTarget,
    };
  }
  return {
    open: async ({ page, summary, onTarget }) => {
      const found = await targetOf({ systemId: page.systemId });
      if (!found) return null;
      const { target, provider } = found;
      const key = await secrets.resolver.resolveSecret({
        name: target.secretName,
      });
      await onTarget(target);
      const url = pageUrl({ pageId: page.id });
      const { externalAlertId } = await provider.createAlert({
        connectionId: target.connectionId,
        externalServiceId: key,
        summary,
        dedupKey: page.id,
        details: { system: page.systemId, page: page.id },
        severity: page.severity,
        priority: found.priority,
        escalationTarget: found.escalationTarget,
        links: url ? [{ label: "Open the on-call alert in Checkstack", url }] : [],
      });
      return {
        externalAlertId,
        provider: resolveText(provider.definition.label),
      };
    },
    close: async ({ page }) => {
      try {
        // Where it was raised, not where the system's attachment points now. A
        // page from an earlier release only has the attachment.
        const attached = page.handoffTarget
          ? null
          : await targetOf({ systemId: page.systemId });
        const target = page.handoffTarget ?? attached?.target;
        const provider = target && providers.get(target.providerId);
        if (!target || !provider) {
          throw new Error("The place the alert was raised in is not known");
        }
        await provider.resolveAlert({
          connectionId: target.connectionId,
          externalServiceId: await secrets.resolver.resolveSecret({
            name: target.secretName,
          }),
          // Raising it may have worked without an answer: it is known there by
          // the key it was raised with.
          externalAlertId: page.externalAlertId ?? page.id,
        });
      } catch (error) {
        // The error text is deliberately not logged: a provider error may echo
        // the request, and the request carries the service key.
        logger.warn(`Closing the external alert of page ${page.id} failed`);
        throw error;
      }
    },
  };
}
