/** The slice of a Bun server the hand-over needs. */
interface Listener {
  port?: number;
  pendingRequests: number;
  stop: (closeActiveConnections?: boolean) => Promise<void>;
}

/**
 * Refuses new connections from outside while this process can still call itself.
 *
 * Plugins call each other over HTTP at `http://localhost:<port>`, also for the
 * access checks of a request. A request or a job that is allowed to finish
 * during the shutdown therefore needs a listener, or it fails on its next such
 * call. So the public listener stops, and one bound to loopback takes its port.
 */
export function listenForSelfCallsOnly({
  server,
  listen,
  onError,
}: {
  server: Listener;
  /** Start a listener for the same requests on this address. */
  listen: (address: { hostname: string; port: number }) => Listener;
  /** The port could not be taken over; the shutdown goes on without it. */
  onError: (error: unknown) => void;
}): {
  /** Requests in flight on either listener. */
  pendingRequests: () => number;
  /** Cuts what is left and frees the port. */
  close: () => Promise<void>;
} {
  // A stopped server no longer knows its port. Without an await in between,
  // nobody else can take it.
  const { port } = server;
  void server.stop();
  let loopback: Listener | undefined;
  try {
    if (port !== undefined) loopback = listen({ hostname: "127.0.0.1", port });
  } catch (error) {
    onError(error);
  }
  return {
    pendingRequests: () =>
      server.pendingRequests + (loopback?.pendingRequests ?? 0),
    close: async () => {
      await Promise.all([server.stop(true), loopback?.stop(true)]);
    },
  };
}
