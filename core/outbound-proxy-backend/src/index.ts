import {
  createBackendPlugin,
  coreServices,
  implementContract,
} from "@checkstack/backend-api";
import {
  outboundProxyCapabilities,
  outboundProxyContract,
  outboundProxySettings,
  pluginMetadata,
} from "@checkstack/outbound-proxy-common";

const os = implementContract(outboundProxyContract);

/**
 * The outbound proxy backend: it owns the proxy settings (read by the update
 * check and usage reporting through `outboundProxySettings`) and serves their
 * get/update procedures. It has no other procedures, but the router must still
 * be registered so the contract and its settings procedures are served.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(outboundProxyCapabilities));
    env.registerSettings(outboundProxySettings);

    env.registerInit({
      deps: { rpc: coreServices.rpc },
      init: async ({ rpc }) => {
        rpc.registerRouter(os.router({}), outboundProxyContract);
      },
    });
  },
});
