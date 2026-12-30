import { networkInterfaces } from "node:os";

/**
 * An address of this machine that is not `127.0.0.1`: packets sent from it come
 * from somebody who is not part of the call. Linux answers on all of 127/8;
 * macOS only has `127.0.0.1`, so there it is the address of the network card.
 */
export function strangerAddress(): string {
  if (process.platform === "linux") return "127.0.0.2";
  const external = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .find(({ family, internal }) => family === "IPv4" && !internal);
  if (!external) {
    throw new Error(
      "This test needs a second IPv4 address. Connect to a network, or run `sudo ifconfig lo0 alias 127.0.0.2`.",
    );
  }
  return external.address;
}
