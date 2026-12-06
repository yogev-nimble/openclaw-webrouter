import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createWebRouterWebSearchProvider } from "./src/provider.js";

export default definePluginEntry({
  id: "webrouter",
  name: "WebRouter",
  description: "WebRouter web search provider for OpenClaw",
  register(api) {
    api.registerWebSearchProvider(createWebRouterWebSearchProvider());
  },
});

export { createWebRouterWebSearchProvider };
