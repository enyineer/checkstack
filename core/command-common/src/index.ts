import { createClientDefinition } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { commandContract } from "./rpc-contract";

export { pluginMetadata } from "./plugin-metadata";
export * from "./rpc-contract";
export { commandMessages, COMMAND_CATEGORY } from "./messages";

/**
 * Client definition for type-safe forPlugin usage.
 * Use: `const client = rpcApi.forPlugin(CommandApi);`
 */
export const CommandApi = createClientDefinition({ plugin: pluginMetadata, contract: commandContract });

