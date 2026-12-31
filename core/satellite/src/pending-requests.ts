import { ConnectionLostError } from "./connection-lost";

interface Pending<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

/**
 * Requests to the core that wait for their answer. Each one ends in exactly one
 * of four ways: answered, refused, timed out, or the connection was lost.
 */
export class PendingRequests<T> {
  private readonly pending = new Map<string, Pending<T>>();

  /** Send a request and wait for the answer that carries the same `key`. */
  request({
    key,
    what,
    timeoutMs,
    send,
  }: {
    key: string;
    /** Names the request in an error: "secrets of check X". */
    what: string;
    timeoutMs: number;
    /** Returns false when there is no connection to send it over. */
    send: () => boolean;
  }): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        settle();
        reject(new Error(`Timed out waiting for ${what}`));
      }, timeoutMs);
      const settle = () => {
        clearTimeout(timer);
        // A newer request for the same key may have taken the place.
        if (this.pending.get(key) === entry) this.pending.delete(key);
      };
      const entry: Pending<T> = {
        resolve: (value) => {
          settle();
          resolve(value);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      };
      this.pending.set(key, entry);
      if (!send()) entry.reject(new ConnectionLostError(what));
    });
  }

  /** The core answered. An unknown key (too late, or never asked) is ignored. */
  resolve({ key, value }: { key: string; value: T }): void {
    this.pending.get(key)?.resolve(value);
  }

  /** The core refused. */
  reject({ key, error }: { key: string; error: Error }): void {
    this.pending.get(key)?.reject(error);
  }

  /** The connection is gone, and with it every answer. */
  connectionLost(): void {
    for (const entry of this.pending.values()) {
      entry.reject(new ConnectionLostError("waiting for its answer"));
    }
  }
}
