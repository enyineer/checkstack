export {
  secretBackendExtensionPoint,
  type SecretBackend,
  type SecretBackendCapabilities,
  type SecretBackendConnection,
  type SecretBackendExtensionPoint,
  type SecretMetadataPage,
  type SecretValue,
} from "./secret-backend";
export {
  secretReferenceExtensionPoint,
  type SecretReferenceCandidate,
  type SecretReferenceContributor,
  type SecretReferenceExtensionPoint,
} from "./secret-reference";
export {
  collectSecretReferenceCandidates,
  findSecretReferencePaths,
} from "./reference-candidates";
export {
  assertSettingsSecretUse,
  decideSettingsSecretUse,
  type AuthorizeSettings,
  type SettingsChange,
  type SettingsSecretVerdict,
} from "./settings-secret-access";
export {
  assertKeptSecretsStayWithDestination,
  keptSecretsAtNewDestination,
  REENTER_SECRET_MESSAGE,
} from "./kept-secret-destination";
