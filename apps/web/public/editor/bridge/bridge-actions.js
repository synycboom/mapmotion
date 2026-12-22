// The reads this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's
// assistant runs the MapMotion Director, the bridge loads this file in a hidden frame
// on MapMotion's origin, which has no editor. Only names in the manifest's
// "actions.agentTools" reach a partner's agents.
//
// Both reads return only public data: place names and coordinates from MapMotion's
// place search, and an editor link built from the caller's own arguments. Neither
// reads or changes anything a visitor did on MapMotion, so both are open to every site.
import { buildEditorLink } from "../editor-link.js";
import { SiteActions } from "../site-actions.js";

/**
 * Shares MapMotion's place search and editor links with the sites that call the
 * Director, so a travel site's assistant can hand its visitor a ready-made fly-through.
 */
class BridgeActions {
  /** Every site on the web: both reads return only public data. */
  static EVERY_SITE = ["*"];

  /** MapMotion's own origin, where the bridge frame runs. */
  static ORIGIN = new URL("../", import.meta.url).origin;

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.searchPlacesAction());
    actions.register(BridgeActions.buildEditorLinkAction());
  }

  static searchPlacesAction() {
    const own = SiteActions.searchPlacesAction();
    return {
      name: own.name,
      description: own.description,
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: own.inputSchema,
      execute: BridgeActions.searchPlaces,
    };
  }

  /**
   * Search through MapMotion's own place search, on MapMotion's origin.
   *
   * :param args: The validated query and optional limit.
   * :return: A promise of {ok, results} with name, detail, lng and lat.
   */
  static async searchPlaces(args) {
    const limit = Math.min(8, Math.max(1, args.limit || 5));
    const url = new URL("/api/geocode", BridgeActions.ORIGIN);
    url.searchParams.set("q", args.query.trim().slice(0, 120));
    url.searchParams.set("limit", String(limit));
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`MapMotion's place search answered ${response.status}.`);
    }
    const body = await response.json();
    return {
      ok: true,
      results: (body.results || []).slice(0, limit).map((hit) => ({
        name: hit.name,
        detail: hit.country,
        lng: hit.coordinate[0],
        lat: hit.coordinate[1],
      })),
    };
  }

  static buildEditorLinkAction() {
    const own = SiteActions.buildEditorLinkAction({});
    return {
      name: own.name,
      description: own.description,
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: own.inputSchema,
      execute: BridgeActions.buildEditorLink,
    };
  }

  static buildEditorLink(args) {
    return buildEditorLink(args, BridgeActions.ORIGIN);
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
