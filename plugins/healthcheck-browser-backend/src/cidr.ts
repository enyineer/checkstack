import { isIP } from "node:net";

/**
 * True for an IP address or a well-formed CIDR (`10.0.0.0/8`, `fd00::/8`) and
 * nothing else. A CIDR ends up in a firewall ruleset, so whitespace, braces or
 * any other text is refused here, in the config, long before the sandbox sees it.
 */
export function isAddressOrCidrText({ value }: { value: string }): boolean {
  const [address, prefix, ...rest] = value.split("/");
  if (rest.length > 0 || address === undefined || address.length === 0) return false;
  const family = isIP(address);
  if (family === 0) return false;
  if (prefix === undefined) return true;
  if (!/^[0-9]{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (family === 4 ? 32 : 128);
}
