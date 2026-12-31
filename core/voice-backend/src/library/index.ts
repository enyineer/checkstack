/**
 * What the init-container prefetch (`@checkstack/voice-speech-prefetch`) reuses
 * of the speech library: the reconciler, the database store
 * and the shared wiring of storage ports. Importing this barrel starts nothing.
 */
export {
  desiredFromCatalog,
  desiredFromInstalls,
  runPrefetch,
  type PrefetchDeps,
} from "./prefetch";
export {
  VOICE_SPEECH_NAMESPACE,
  reconcileSpeechEngines,
  speechNamespaceDefinition,
  type ReconcileResult,
} from "./reconciler";
export {
  createLibraryStoragePort,
  createReconcilerStorage,
} from "./storage-ports";
export { createDatabaseLeases, createLibraryStore } from "./store";
export { newPodId } from "./pod-id";
export { pinsOf } from "./library-service";
export * as voiceSchema from "../schema";
export { resolveVoiceDir } from "../data-dir";
