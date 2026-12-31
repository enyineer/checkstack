import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import type { BrowserRunOutcome, BrowserRunRequest } from "./execute";

/**
 * Browser transport client. One `exec` runs a whole flow (the steps are the
 * request), because a browser session cannot be split across collectors: the
 * page state lives in the browser for the length of the flow.
 */
export type BrowserTransportClient = TransportClient<
  BrowserRunRequest,
  BrowserRunOutcome
>;

/** The browser strategy plugin, typed by its transport client. */
export const browserTransportPlugin =
  defineTransportPlugin<BrowserTransportClient>({ pluginMetadata });
