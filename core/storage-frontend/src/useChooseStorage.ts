import { CHANGES_SAVED } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  StorageApi,
  type AdapterInfo,
  type StorageSizeClass,
} from "@checkstack/storage-common";

/** A choice that was refused because the storage option did not pass its test. */
export interface FailedChoice {
  adapter: AdapterInfo;
  reason: string;
}

/**
 * Choose where new files of one size go. The option is tested first (write,
 * read and delete a small file), so a choice that cannot work never replaces
 * one that does. Files that are already stored are not touched.
 */
export function useChooseStorage() {
  const client = usePluginClient(StorageApi);
  const test = client.testAdapter.useGatedMutation({
    toast: { fail: "Could not test the storage" },
  });
  const select = client.selectAdapter.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not change where files go" },
  });

  const choose = async ({
    sizeClass,
    adapter,
  }: {
    sizeClass: StorageSizeClass;
    /** `null` turns files of this size off. */
    adapter: AdapterInfo | null;
  }): Promise<FailedChoice | undefined> => {
    try {
      if (adapter) {
        const result = await test.mutateAsync({ adapterId: adapter.id });
        if (!result.ok) return { adapter, reason: result.message };
      }
      await select.mutateAsync({ sizeClass, adapterId: adapter?.id ?? null });
    } catch {
      // The failure toast of the mutation already says what went wrong.
    }
    return undefined;
  };

  return {
    choose,
    allowed: select.allowed,
    testing: test.isPending,
    pending: test.isPending || select.isPending,
  };
}
