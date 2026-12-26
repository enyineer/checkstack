import { type SecretMaskingContext } from "@checkstack/backend-api";
import { maskSecrets, maskSecretsDeep } from "@checkstack/secrets-common";

/**
 * Build a masking context from a run's resolved secret values.
 */
export function createMaskingContext({
  values,
}: {
  values: Iterable<string>;
}): SecretMaskingContext {
  const valueSet = new Set<string>(values);
  return {
    get size() {
      return valueSet.size;
    },
    maskText(text) {
      if (valueSet.size === 0) return text;
      return maskSecrets({ text, values: valueSet });
    },
    maskDeep(value) {
      if (valueSet.size === 0) return value;
      return maskSecretsDeep({ value, values: valueSet });
    },
  };
}
