export {
  connectGuardedTcp,
  connectGuardedTls,
  resolveGuardedTarget,
  tlsServerName,
  upgradeToTls,
  withGuardedAddress,
  type GuardedAddress,
  type ConnectedTcp,
  type ConnectedTls,
  type EgressPolicy,
  type TlsTrust,
} from "./guarded-socket";
export { SocketLineReader } from "./line-reader";
export { describeTlsPeer, type TlsPeerInfo } from "./tls-peer";
export { createSerialQueue } from "./serial-queue";
