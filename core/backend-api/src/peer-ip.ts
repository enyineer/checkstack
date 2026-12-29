/**
 * Header that carries the address a request's connection came from. The host
 * sets it on every request it receives and discards a value the client sent, so
 * a handler can trust it. Behind a reverse proxy it is the proxy's address.
 */
export const PEER_IP_HEADER = "x-checkstack-peer-ip";

/** Set {@link PEER_IP_HEADER} on an incoming request (the host's only caller). */
export function stampPeerIp({
  headers,
  peerIp,
}: {
  headers: Headers;
  peerIp: string | undefined;
}): void {
  if (peerIp) headers.set(PEER_IP_HEADER, peerIp);
  else headers.delete(PEER_IP_HEADER);
}
