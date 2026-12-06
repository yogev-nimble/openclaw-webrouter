import { definePluginEntry } from "openclaw/plugin-sdk/plugin-entry";
import { createWebRouterWebSearchProvider } from "./src/provider.js";

export default definePluginEntry({
  id: "webrouter",
  name: "WebRouter",
  description: "Keyless web search for OpenClaw, powered by WebRouter. No API key or signup needed.",
  register(api) {
    api.registerWebSearchProvider(createWebRouterWebSearchProvider());
  },
});

export { createWebRouterWebSearchProvider };
