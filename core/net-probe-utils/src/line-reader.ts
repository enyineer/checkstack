import type { Socket } from "node:net";

interface Waiter {
  resolve: (line: string) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Reads CRLF/LF terminated lines from a socket for line protocols (SMTP,
 * POP3, FTP, ...). It owns the socket's `data`/`close`/`error` listeners until
 * {@link SocketLineReader.detach} is called, which is what a STARTTLS upgrade
 * needs: the plaintext reader is detached, the socket is wrapped in TLS, and a
 * fresh reader is attached to the TLS socket.
 */
export class SocketLineReader {
  private buffer = "";
  private readonly lines: string[] = [];
  private waiter: Waiter | undefined;
  private failure: Error | undefined;
  private detached = false;

  private readonly onData = (chunk: Buffer): void => {
    this.buffer += chunk.toString("utf8");
    let index = this.buffer.indexOf("\n");
    while (index !== -1) {
      this.lines.push(this.buffer.slice(0, index).replace(/\r$/, ""));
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
    const line = this.lines.shift();
    if (line === undefined) return;
    this.waiter = undefined;
    clearTimeout(waiter.timer);
    waiter.resolve(line);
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
    const buffered = this.lines.shift();
    if (buffered !== undefined) return Promise.resolve(buffered);
    if (this.failure) return Promise.reject(this.failure);
    if (this.waiter) {
      return Promise.reject(new Error("Another read is already pending"));
    }
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = undefined;
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for the server`));
      }, timeoutMs);
      this.waiter = { resolve, reject, timer };
    });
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
