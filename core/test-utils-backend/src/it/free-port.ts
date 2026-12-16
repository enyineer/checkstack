import net from "node:net";

/** An unused TCP port on `host` (bind to 0, read it, release it). */
export async function freePort({ host = "127.0.0.1" }: { host?: string } = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("could not determine a free port"));
      });
    });
  });
}
