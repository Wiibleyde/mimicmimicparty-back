import { app } from "./http/app";
import { websocketHandler } from "./ws/handler";

export function createServer(port: number) {
  return Bun.serve({
    port,
    fetch: app.fetch,
    websocket: websocketHandler,
  });
}
