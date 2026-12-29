import type { Socket } from "node:net";

interface Waiter {
  resolve: (line: string) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * What a server may send ahead of the reads, and in one reply. A real reply of
 * a line protocol is a few KB; past these limits the read fails instead of
 * letting one server fill the memory of the process that probes it.
 */
const MAX_BUFFERED_CHARS = 1024 * 1024;
const MAX_REPLY_LINES = 1000;

const timedOut = ({ timeoutMs }: { timeoutMs: number }) =>
  new Error(`Timed out after ${timeoutMs}ms waiting for the server`);

/**
 * Reads CRLF/LF terminated lines from a socket for line protocols (SMTP,
 * POP3, FTP, ...). It owns the socket's `data`/`close`/`error` listeners until
 * {@link SocketLineReader.detach} is called, which is what a STARTTLS upgrade
 * needs: the plaintext reader is detached, the socket is wrapped in TLS, and a
 * fresh reader is attached to the TLS socket.
 *
 * A server that sends more than 1 MB ahead of the reads fails the read and the
 * socket is destroyed.
 */
export class SocketLineReader {
  private buffer = "";
  private readonly lines: string[] = [];
  /** Characters held in `buffer` and `lines`. */
  private held = 0;
  private waiter: Waiter | undefined;
  private failure: Error | undefined;
  private detached = false;

  private readonly onData = (chunk: Buffer): void => {
    if (this.failure) return;
    const text = chunk.toString("utf8");
    this.held += text.length;
    if (this.held > MAX_BUFFERED_CHARS) {
      this.lines.length = 0;
      this.abort(new Error("The server sent more data than a reply can hold"));
      return;
    }
    this.buffer += text;
    let index = this.buffer.indexOf("\n");
    while (index !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/, "");
      this.lines.push(line);
      // Count a queued line as its text plus one, so an empty line counts too.
      this.held -= index - line.length;
      this.buffer = this.buffer.slice(index + 1);
      index = this.buffer.indexOf("\n");
    }
    this.flush();
  };

  private readonly onClose = (): void => {
    this.fail(new Error("Connection closed by the server"));
  };

  private readonly onError = (error: Error): void => {
    this.fail(error);
  };

  constructor(private readonly socket: Socket) {
    socket.on("data", this.onData);
    socket.on("close", this.onClose);
    socket.on("error", this.onError);
  }

  private flush(): void {
    const waiter = this.waiter;
    if (!waiter) return;
    const line = this.take();
    if (line === undefined) return;
    this.waiter = undefined;
    clearTimeout(waiter.timer);
    waiter.resolve(line);
  }

  private take(): string | undefined {
    const line = this.lines.shift();
    if (line !== undefined) this.held -= line.length + 1;
    return line;
  }

  /** Fail this and every later read, and drop the connection. */
  private abort(error: Error): Error {
    this.buffer = "";
    this.fail(error);
    this.socket.destroy();
    return error;
  }

  private fail(error: Error): void {
    this.failure ??= error;
    const waiter = this.waiter;
    if (!waiter) return;
    this.waiter = undefined;
    clearTimeout(waiter.timer);
    waiter.reject(error);
  }

  /** The next line (without its terminator), or a rejection on timeout/close. */
  readLine({ timeoutMs }: { timeoutMs: number }): Promise<string> {
    const buffered = this.take();
    if (buffered !== undefined) return Promise.resolve(buffered);
    if (this.failure) return Promise.reject(this.failure);
    if (this.waiter) {
      return Promise.reject(new Error("Another read is already pending"));
    }
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = undefined;
        reject(timedOut({ timeoutMs }));
      }, timeoutMs);
      this.waiter = { resolve, reject, timer };
    });
  }

  /**
   * Read the lines of ONE multi-line reply, up to and including the line
   * `isLast` accepts. `timeoutMs` covers the whole reply, so a server that
   * trickles lines cannot keep a probe open, and a reply that never ends fails.
   * An error thrown by `isLast` (a malformed line) rejects the read.
   */
  async readReply({
    timeoutMs,
    isLast,
  }: {
    timeoutMs: number;
    isLast: (line: string) => boolean;
  }): Promise<string[]> {
    const deadline = performance.now() + timeoutMs;
    const lines: string[] = [];
    let size = 0;
    for (;;) {
      const left = deadline - performance.now();
      if (left <= 0) throw this.abort(timedOut({ timeoutMs }));
      const line = await this.readLine({ timeoutMs: left }).catch(
        (error: unknown) => {
          // The rest of the time ran out: name the limit of the whole reply.
          throw this.failure || this.waiter ? error : timedOut({ timeoutMs });
        },
      );
      lines.push(line);
      size += line.length;
      if (isLast(line)) return lines;
      if (lines.length >= MAX_REPLY_LINES || size > MAX_BUFFERED_CHARS) {
        throw this.abort(new Error("The server sent a reply that does not end"));
      }
    }
  }

  /**
   * Stop listening. Returns whether bytes were already buffered: a server that
   * sends data before the STARTTLS handshake (a plaintext-injection attempt)
   * leaves leftovers, and the caller must treat that as a failed upgrade.
   */
  detach(): { leftover: boolean } {
    if (!this.detached) {
      this.detached = true;
      this.socket.off("data", this.onData);
      this.socket.off("close", this.onClose);
      this.socket.off("error", this.onError);
    }
    return { leftover: this.buffer.length > 0 || this.lines.length > 0 };
  }
}
