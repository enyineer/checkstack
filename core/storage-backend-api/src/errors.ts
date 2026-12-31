import { isBrandedInstance } from "@checkstack/common";
import type { StorageSizeClass } from "@checkstack/storage-common";

/** Why a storage operation failed, as a stable code a caller can branch on. */
export type StorageErrorCode =
  | "not-configured"
  | "integrity"
  | "too-large"
  | "unknown-namespace"
  | "adapter-unavailable"
  | "not-found";

const STORAGE_ERROR_BRAND = Symbol.for("checkstack.storage-backend-api.StorageError");

/** Base class of every error the storage platform raises. */
export class StorageError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [STORAGE_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: StorageError,
      brand: STORAGE_ERROR_BRAND,
      value,
    });
  }

  readonly code: StorageErrorCode;
  constructor({
    code,
    message,
    cause,
  }: {
    code: StorageErrorCode;
    message: string;
    cause?: unknown;
  }) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "StorageError";
    this.code = code;
  }
}

/**
 * The size class of a namespace has no adapter (large files before an
 * administrator chose one). Features show `message` as the state of the
 * feature instead of failing obscurely.
 */
export class StorageNotConfiguredError extends StorageError {
  readonly sizeClass: StorageSizeClass;
  readonly namespace: string;
  constructor({
    namespace,
    sizeClass,
  }: {
    namespace: string;
    sizeClass: StorageSizeClass;
  }) {
    super({
      code: "not-configured",
      message:
        sizeClass === "large"
          ? "Large files have no place to go yet. An administrator can choose one in Settings > Platform > Storage: S3-compatible storage or a local folder."
          : "Small files have no place to go yet. An administrator can choose one in Settings > Platform > Storage.",
    });
    this.name = "StorageNotConfiguredError";
    this.sizeClass = sizeClass;
    this.namespace = namespace;
  }
}

const STORAGE_INTEGRITY_ERROR_BRAND = Symbol.for("checkstack.storage-backend-api.StorageIntegrityError");

/** The bytes written do not match the declared SHA-256 or size. Nothing was kept. */
export class StorageIntegrityError extends StorageError {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [STORAGE_INTEGRITY_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: StorageIntegrityError,
      brand: STORAGE_INTEGRITY_ERROR_BRAND,
      value,
    });
  }

  constructor({ message }: { message: string }) {
    super({ code: "integrity", message });
    this.name = "StorageIntegrityError";
  }
}

/** The object is larger than the adapter holds. */
export class StorageObjectTooLargeError extends StorageError {
  readonly maxObjectBytes: number;
  constructor({
    size,
    maxObjectBytes,
    adapterName,
  }: {
    size: number;
    maxObjectBytes: number;
    adapterName: string;
  }) {
    super({
      code: "too-large",
      message: `The file is too large: it has ${size} bytes, and ${adapterName} stores at most ${maxObjectBytes} bytes per file.`,
    });
    this.name = "StorageObjectTooLargeError";
    this.maxObjectBytes = maxObjectBytes;
  }
}

/** The namespace was never registered by a feature on this instance. */
export class StorageUnknownNamespaceError extends StorageError {
  constructor({ namespace }: { namespace: string }) {
    super({
      code: "unknown-namespace",
      message: `No installed feature stores files under "${namespace}".`,
    });
    this.name = "StorageUnknownNamespaceError";
  }
}

/** The adapter holding an object is not installed or not configured anymore. */
export class StorageAdapterUnavailableError extends StorageError {
  constructor({ adapterId, cause }: { adapterId: string; cause?: unknown }) {
    super({
      code: "adapter-unavailable",
      message: `The storage "${adapterId}" is not available: it is not installed or not set up.`,
      cause,
    });
    this.name = "StorageAdapterUnavailableError";
  }
}
