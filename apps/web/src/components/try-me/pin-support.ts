/**
 * How the drawer's pin reaches the router.
 *
 * `router-select-provider` names one provider, and the router resolves the name
 * among its primaries and its backups alike (smart-router v1.8.6, MAG-6802). So
 * the drawer pins a backup the way it pins a primary.
 *
 * The router can still refuse a pin: a provider it has blocked, whichever tier
 * it is in, and every backup on a router older than v1.8.6. Its answer is
 *
 *   -32091 The selected provider cannot be asked.  (PROVIDER_UNAVAILABLE)
 *
 * The drawer predicts neither. It sends the request and shows that answer: the
 * router knows which providers it has blocked, and the config does not say.
 */

/** Which pool the values file puts this endpoint in. */
export type UpstreamTier = "primary" | "backup";

/** The transports the drawer drives. */
export type PinTransport = "http" | "ws" | "grpc";

/**
 * How a pin reaches the router on this transport, or null where none can.
 *
 * - `header`: an HTTP request carries `router-select-provider`, and Send does.
 * - `metadata`: the router's gRPC listener hands call metadata to the same
 *   directive parser as an HTTP header. The browser can't dial gRPC, so only
 *   the snippets carry it.
 * - `null` on a WebSocket: the router parses every frame with no request
 *   headers (`protocol/chainlib/consumer_websocket_manager.go`), so no
 *   directive reaches it, whichever client opened the socket.
 */
export function pinCarrierFor(transport: PinTransport): "header" | "metadata" | null {
  if (transport === "ws") return null;
  return transport === "grpc" ? "metadata" : "header";
}
