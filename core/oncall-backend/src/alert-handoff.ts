import { type SecretResolverService } from "@checkstack/backend-api";
import { resolveText } from "@checkstack/common";
import type { Schedule } from "@checkstack/oncall-common";
import type { OnCallResolver } from "./on-call";
import type { PagingDeps } from "./paging-service";
import type {
  ScheduleProviderHandle,
  ScheduleProviderRegistry,
} from "./providers";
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
  /** The provider, schedule and service key a page's hand-off would use. */
  async function targetOf({ systemId }: { systemId: string }): Promise<{
    schedule: Schedule;
    provider: ScheduleProviderHandle;
    key: string;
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
      schedule: effective.schedule,
      provider,
      key: await secrets.resolver.resolveSecret({ name: secretName }),
      priority: settings.priority,
      escalationTarget: settings.escalationTarget,
    };
  }
  return {
    open: async ({ page, summary }) => {
      const target = await targetOf({ systemId: page.systemId });
      if (!target) return null;
      const url = pageUrl({ pageId: page.id });
      const { externalAlertId } = await target.provider.createAlert({
        connectionId: target.schedule.providerConfigRef,
        externalServiceId: target.key,
        summary,
        dedupKey: page.id,
        details: { system: page.systemId, page: page.id },
        severity: page.severity,
        priority: target.priority,
        escalationTarget: target.escalationTarget,
        links: url ? [{ label: "Open the on-call alert in Checkstack", url }] : [],
      });
      return {
        externalAlertId,
        provider: resolveText(target.provider.definition.label),
      };
    },
    close: async ({ page }) => {
      if (!page.externalAlertId) return;
      try {
        const target = await targetOf({ systemId: page.systemId });
        if (!target) return;
        await target.provider.resolveAlert({
          connectionId: target.schedule.providerConfigRef,
          externalServiceId: target.key,
          externalAlertId: page.externalAlertId,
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
