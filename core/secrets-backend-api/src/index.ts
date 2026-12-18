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
