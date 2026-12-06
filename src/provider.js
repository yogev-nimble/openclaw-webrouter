import { readPositiveIntegerParam, readStringParam } from "openclaw/plugin-sdk/param-readers";
import {
  WEB_SEARCH_QUERY_COUNT_PROPERTIES,
  createWebSearchProviderContractFields,
} from "openclaw/plugin-sdk/provider-web-search-contract";
import { PLUGIN_ID, runWebRouterSearch } from "./client.js";

const WebRouterSearchSchema = {
  type: "object",
  properties: {
    ...WEB_SEARCH_QUERY_COUNT_PROPERTIES,
    country: {
      type: "string",
      description: "Optional two-letter country to search from, such as US or DE.",
    },
    locale: {
      type: "string",
      description: "Optional language of the results, such as en or fr.",
    },
    recency: {
      type: "string",
      enum: ["day", "week", "month", "year"],
      description: "Optional: only results from this recent period.",
    },
  },
  additionalProperties: false,
};

export function createWebRouterWebSearchProvider() {
  return {
    id: PLUGIN_ID,
    label: "WebRouter Search",
    hint: "Web search through WebRouter; works with no API key",
    onboardingScopes: ["text-inference"],
    requiresCredential: false,
    envVars: [],
    placeholder: "(no key needed)",
    signupUrl: "https://github.com/Nimbleway/webrouter",
    docsUrl: "https://docs.webrouter.net/",
    autoDetectOrder: 150,
    credentialPath: "",
    ...createWebSearchProviderContractFields({
      credentialPath: "",
      searchCredential: { type: "scoped", scopeId: PLUGIN_ID },
      selectionPluginId: PLUGIN_ID,
    }),
    createTool: (ctx) => ({
      description:
        "Search the web through WebRouter. Returns titles, URLs, and snippets; works with no API key.",
      parameters: WebRouterSearchSchema,
      execute: async (args, context) => {
        context?.signal?.throwIfAborted();
        const searchConfig = ctx.searchConfig;
        return await runWebRouterSearch({
          config: ctx.config,
          query: readStringParam(args, "query", { required: true }),
          count:
            readPositiveIntegerParam(args, "count", {
              max: 10,
              message: "count must be an integer from 1 to 10.",
            }) ?? searchConfig?.maxResults,
          timeoutSeconds: searchConfig?.timeoutSeconds,
          country: readStringParam(args, "country"),
          locale: readStringParam(args, "locale"),
          recency: readStringParam(args, "recency"),
          ...(context?.signal ? { signal: context.signal } : {}),
        });
      },
    }),
  };
}
