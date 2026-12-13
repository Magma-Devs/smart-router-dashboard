import type { FastifyInstance } from "fastify";
import type { RouterConfigResponse } from "@sr/shared";
import { config } from "../config.js";

export async function configRoutes(app: FastifyInstance) {
  // The router topology (chains, interfaces, backing endpoints) the dashboard
  // reflects, read from the mounted config, with whether that file could be
  // read. It also tells the Try-me drawer who sends the router leg: this api,
  // or the browser.
  app.get(
    "/api/config/routers",
    { schema: { tags: ["Config"], summary: "Router topology from the mounted config, and whether the config could be read" } },
    async (): Promise<RouterConfigResponse> => ({
      ...app.routerConfig.getConfiguration(),
      routerRelay: config.routerRelay.enabled,
    }),
  );
}
