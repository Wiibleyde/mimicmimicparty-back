import { app } from "./http/app";
import { websocketHandler } from "./ws/handler";

export function createServer(port: number) {
  return Bun.serve({
    port,
    routes: {
      "/ws": (req, server) => {
        const upgraded = server.upgrade(req, { data: { clientId: crypto.randomUUID() } });
        if (upgraded) return undefined;
        return new Response("Expected a WebSocket upgrade", { status: 426 });
      },
    },
    websocket: websocketHandler,
    fetch: app.fetch,
  });
}
