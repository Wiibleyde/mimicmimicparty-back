import { app } from "../src/http/app";

const response = await app.request("/openapi.json");
await Bun.write("openapi.json", await response.text());
