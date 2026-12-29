import type { Socket } from "node:net";
import { SocketLineReader } from "@checkstack/net-probe-utils";

/** One complete (possibly multi-line) SMTP reply. */
export interface SmtpReply {
  code: number;
  /** Each line's text without the status code. */
  lines: string[];
  /** All lines joined with a space. */
  text: string;
}

const REPLY_LINE = /^(\d{3})([ -])(.*)$/;

/**
 * A thin SMTP line client over one socket. It owns the line reader and can
 * swap the socket for its TLS-wrapped successor (STARTTLS) without losing the
 * command state.
 */
export class SmtpConnection {
  private reader: SocketLineReader;

  constructor(
    private socket: Socket,
    private readonly timeoutMs: number,
  ) {
    this.reader = new SocketLineReader(socket);
  }

  /** Read one reply; rejects on timeout, close, a malformed line or a reply without an end. */
  async readReply(): Promise<SmtpReply> {
    const lines: string[] = [];
    let code = 0;
    await this.reader.readReply({
      timeoutMs: this.timeoutMs,
      isLast: (raw) => {
        const match = REPLY_LINE.exec(raw);
        if (!match) throw new Error(`Malformed SMTP reply: ${raw.slice(0, 80)}`);
        code = Number(match[1]);
        lines.push(match[3] ?? "");
        return match[2] === " ";
      },
    });
    return { code, lines, text: lines.join(" ") };
  }

  /** Send one command line and read its reply. */
  async command({ line }: { line: string }): Promise<SmtpReply> {
    this.socket.write(`${line}\r\n`);
    return this.readReply();
  }

  /**
   * Swap in the TLS-wrapped socket after a successful STARTTLS. Call
   * {@link detachForTlsUpgrade} first. Throws when the server pushed bytes
   * before the handshake (a plaintext injection attempt).
   */
  detachForTlsUpgrade(): void {
    if (this.reader.detach().leftover) {
      throw new Error(
        "The server sent data before the TLS handshake finished; refusing to continue (possible STARTTLS injection)",
      );
    }
  }

  attach({ socket }: { socket: Socket }): void {
    this.socket = socket;
    this.reader = new SocketLineReader(socket);
  }

  close(): void {
    this.socket.destroy();
  }

  /** Say goodbye politely, then drop the socket. Never throws. */
  async quit(): Promise<void> {
    try {
      this.socket.write("QUIT\r\n");
    } catch {
      // already closed
    }
    this.socket.destroy();
  }
}

/** The EHLO extension lines, parsed. */
export interface EhloCapabilities {
  /** Upper-cased extension keywords (`STARTTLS`, `AUTH`, `SIZE`, ...). */
  keywords: string[];
  authMechanisms: string[];
  maxMessageSizeBytes: number | undefined;
  supportsStarttls: boolean;
}

/** Parse the lines of a 250 EHLO reply (the first line is the greeting). */
export function parseEhloCapabilities({
  lines,
}: {
  lines: string[];
}): EhloCapabilities {
  const keywords: string[] = [];
  let authMechanisms: string[] = [];
  let maxMessageSizeBytes: number | undefined;
  for (const line of lines.slice(1)) {
    const [keyword = "", ...args] = line.trim().split(/\s+/);
    const upper = keyword.toUpperCase();
    if (upper === "") continue;
    keywords.push(upper);
    if (upper === "AUTH") {
      authMechanisms = args.map((value) => value.toUpperCase());
    } else if (upper === "SIZE") {
      const size = Number(args[0]);
      if (Number.isFinite(size) && size > 0) maxMessageSizeBytes = size;
    }
  }
  return {
    keywords,
    authMechanisms,
    maxMessageSizeBytes,
    supportsStarttls: keywords.includes("STARTTLS"),
  };
}
