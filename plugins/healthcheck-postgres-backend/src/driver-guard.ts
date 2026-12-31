import { createRequire } from "node:module";
import type { Duplex } from "node:stream";
import { extractErrorMessage } from "@checkstack/common";
import type { Client } from "pg";

interface BufferReaderPrototype {
  offset: number;
  buffer: Buffer;
  string(length: number): string;
}

/**
 * pg reads the fields of an error message until it finds the closing NUL. At
 * the end of the data its reader answers "" forever, so ONE malformed message
 * from the monitored server keeps the event loop busy for good, and no timeout
 * can fire. Reading past the end throws instead.
 *
 * Resolved from pg itself, so this is the instance the driver uses.
 */
const requireFromPg = createRequire(createRequire(import.meta.url).resolve("pg"));
const { BufferReader }: { BufferReader: { prototype: BufferReaderPrototype } } =
  requireFromPg("pg-protocol/dist/buffer-reader.js");
const readString = BufferReader.prototype.string;
BufferReader.prototype.string = function (length) {
  if (this.offset + length > this.buffer.length) {
    throw new Error("Malformed message from the PostgreSQL server");
  }
  return readString.call(this, length);
};

/** An error thrown while a chunk is parsed ends the connection, not the process. */
function containDataErrors({ stream }: { stream: Duplex }): void {
  const emit = stream.emit;
  stream.emit = (event: string | symbol, ...args: unknown[]): boolean => {
    try {
      return emit.call(stream, event, ...args);
    } catch (error) {
      if (event !== "data") throw error;
      stream.destroy(new Error(extractErrorMessage(error)));
      return true;
    }
  };
}

/**
 * Make a new client safe against whatever the monitored server does. pg parses
 * in the socket's `data` event and also emits a lost connection as an `error`
 * event: both happen outside any promise. Call before `connect()`.
 */
export function guardClient({ client }: { client: Client }): void {
  client.on("error", () => {});
  containDataErrors({ stream: client.connection.stream });
  // With TLS the driver swaps in a new stream once the server agreed.
  client.connection.on("sslconnect", () =>
    containDataErrors({ stream: client.connection.stream }),
  );
}
