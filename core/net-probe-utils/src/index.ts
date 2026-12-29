export {
  connectGuardedTcp,
  connectGuardedTls,
  resolveGuardedTarget,
  upgradeToTls,
  type ConnectedTcp,
  type ConnectedTls,
  type EgressPolicy,
  type TlsTrust,
} from "./guarded-socket";
export { SocketLineReader } from "./line-reader";
export { describeTlsPeer, type TlsPeerInfo } from "./tls-peer";
export { createSerialQueue } from "./serial-queue";
