// Registers the MapMotion editor's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps a method of window.__mapmotion, which the editor page installs
// (apps/web/lib/director.ts). Those methods run the same state setters as the editor's
// own panels and check their input first, so the Director and the visitor follow one
// set of rules. Nothing here copies those rules: this file only describes the
// operations to the model and passes calls through.
import { buildEditorLink, MODE_CODES, LINK_FORMATS, LINK_STYLES } from "./editor-link.js";

/**
 * The editor's page object, or null before the editor has started.
 *
 * :return: The object the editor installed on window.__mapmotion.
 */
function editor() {
  return typeof window !== "undefined" && window.__mapmotion ? window.__mapmotion : null;
}

/** The refusal every action gives when the editor is not on the page. */
const NO_EDITOR = Object.freeze({
  ok: false,
  reason: "The MapMotion editor is not open on this page, so nothing changed.",
});

/**
 * The options the editor accepts, read from the page when the actions register, so
 * each enum below holds only real ids. Falls back to the published defaults when the
 * editor is not on the page (as in tests of this file alone).
 *
 * :return: Lists of style, format, travel mode, zoom preset and bearing mode ids.
 */
function options() {
  const state = editor()?.getState?.();
  const o = state && state.options ? state.options : null;
  const ids = (list, fallback) => (Array.isArray(list) && list.length ? list.map((x) => x.id) : fallback);
  return {
    styles: ids(o?.styles, [...LINK_STYLES]),
    formats: ids(o?.formats, [...LINK_FORMATS]),
    legModes: ids(o?.legModes, Object.keys(MODE_CODES)),
    zoomPresets: ids(o?.zoomPresets, ["auto", "street", "district", "city", "region", "country", "continent", "world"]),
    bearingModes: ids(o?.bearingModes, ["fixed", "travel"]),
  };
}

/**
 * Describes the editor's operations as actions the agents can call.
 *
 * The runtime validates arguments against inputSchema before execute runs, and asks
 * the visitor to confirm "irreversible" actions first.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    const o = options();
    actions.register(SiteActions.getProjectAction());
    actions.register(SiteActions.searchPlacesAction());
    actions.register(SiteActions.setTripAction(o));
    actions.register(SiteActions.setLookAction(o));
    actions.register(SiteActions.setTitlesAction());
    actions.register(SiteActions.snapToBeatAction());
    actions.register(SiteActions.playPreviewAction());
    actions.register(SiteActions.undoAction());
    actions.register(SiteActions.buildEditorLinkAction(o));
    actions.register(SiteActions.exportVideoAction());
  }

  static getProjectAction() {
    return {
      name: "get_project",
      description: "Read the project open in the editor: stops (with coordinates), legs and their travel modes, map style, frame, speed, camera, title card, video length, whether a soundtrack is loaded, the share link, whether Undo is available, and the ids every other tool accepts. Changes nothing. Call it at the start of each turn that answers about or changes the project: the visitor can also edit by hand.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: SiteActions.getProject,
    };
  }

  static getProject() {
    const page = editor();
    return page ? page.getState() : NO_EDITOR;
  }

  static searchPlacesAction() {
    return {
      name: "search_places",
      description: "Look up a city, town or landmark by name and get matches with exact coordinates, best first. Changes nothing. Use one query per place, such as \"Cortina d'Ampezzo\" or \"Kyoto\", and take coordinates only from these results. Returns ok false with a reason when the query is too short.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 2, maxLength: 120, description: "One place name, optionally with its country." },
          limit: { type: "integer", minimum: 1, maximum: 8, description: "How many matches to return. Default 5." },
        },
      },
      execute: SiteActions.searchPlaces,
    };
  }

  static async searchPlaces(args) {
    const page = editor();
    return page ? page.searchPlaces(args.query, args.limit) : NO_EDITOR;
  }

  static setTripAction(o) {
    return {
      name: "set_trip",
      description: "Replace the trip on the map with these stops, in travel order, and how to travel each leg. Use only coordinates from website_search_places or website_get_project. Removes imported tracks and per-stop zooms of the old trip; the visitor can undo it with website_undo_director_change. Returns the new stop names, or ok false with a reason and nothing changed. If the visitor asked to review changes first, nothing changes yet: it returns proposed true and the change waits in the Director panel until they press Apply; then say it is waiting, never that it is on the map. Call it only when the visitor asks for a trip.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["stops"],
        properties: {
          stops: {
            type: "array",
            minItems: 2,
            maxItems: 12,
            description: "The stops in travel order.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "lng", "lat"],
              properties: {
                name: { type: "string", minLength: 1, maxLength: 60, description: "The label shown on the map, such as \"Cortina\"." },
                lng: { type: "number", minimum: -180, maximum: 180, description: "Longitude from website_search_places." },
                lat: { type: "number", minimum: -85, maximum: 85, description: "Latitude from website_search_places." },
              },
            },
          },
          legModes: {
            type: "array",
            maxItems: 11,
            description: "How to travel each leg, one per gap between stops (stops minus one). Missing legs fly (air). car, moto, bike and walk follow real roads; air, train and sea draw an arc.",
            items: { type: "string", enum: o.legModes },
          },
        },
      },
      execute: SiteActions.setTrip,
    };
  }

  static setTrip(args) {
    const page = editor();
    return page ? page.setTrip(args) : NO_EDITOR;
  }

  static setLookAction(o) {
    return {
      name: "set_look",
      description: "Change how the video looks and moves: map style, frame, playback speed, camera framing, how the camera turns and how high it arcs, globe view and tilt. Give only the settings to change; the rest stay. The visitor can undo it with website_undo_director_change. Returns what changed, or ok false with a reason and nothing changed. If the visitor asked to review changes first, nothing changes yet: it returns proposed true and the change waits in the Director panel until they press Apply; then say it is waiting, never that it is on the map. Call it only when the visitor asks for a trip or a change to how it looks.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          styleId: { type: "string", enum: o.styles, description: "Map style id from website_get_project options.styles." },
          format: { type: "string", enum: o.formats, description: "16x9 landscape (YouTube), 9x16 vertical (TikTok, Reels, Shorts) or 1x1 square." },
          speed: { type: "number", minimum: 0.5, maximum: 2, description: "Playback speed. 1 is normal, higher is faster and shorter." },
          zoomPreset: { type: "string", enum: o.zoomPresets, description: "How close the camera frames each stop. auto picks from the distances." },
          bearingMode: { type: "string", enum: o.bearingModes, description: "fixed keeps north up; travel turns the map so the route always heads up." },
          orbit: { type: "number", minimum: -45, maximum: 45, description: "Degrees the camera turns around each stop while it pauses there. 0 for none." },
          arc: { type: "number", minimum: 0.8, maximum: 3, description: "How high the camera climbs between stops. 1.42 is the default." },
          globe: { type: "boolean", description: "true shows a 3D globe, false a flat map." },
          pitch: { type: "number", minimum: 0, maximum: 60, description: "Camera tilt in degrees. 0 looks straight down." },
        },
      },
      execute: SiteActions.setLook,
    };
  }

  static setLook(args) {
    const page = editor();
    return page ? page.setLook(args) : NO_EDITOR;
  }

  static setTitlesAction() {
    return {
      name: "set_titles",
      description: "Set the title card shown over the start of the video, its subtitle, and whether an outro card repeats the title at the end. An empty string removes that line. The visitor can undo it. Returns what changed, or ok false with a reason. If the visitor asked to review changes first, nothing changes yet: it returns proposed true and the change waits in the Director panel until they press Apply; then say it is waiting, never that it is on the map. Call it only when the visitor asks for a trip or a title.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string", maxLength: 60, description: "The main title, such as \"Dolomites in 6 days\"." },
          subtitle: { type: "string", maxLength: 80, description: "A smaller line under the title, such as the month and year." },
          outro: { type: "boolean", description: "true adds an outro card at the end." },
        },
      },
      execute: SiteActions.setTitles,
    };
  }

  static setTitles(args) {
    const page = editor();
    return page ? page.setTitles(args) : NO_EDITOR;
  }

  static snapToBeatAction() {
    return {
      name: "snap_to_beat",
      description: "Time the video to the soundtrack the visitor loaded: every leg and pause becomes a whole number of beats, so cuts land on the music. Needs a soundtrack: website_get_project says whether one is loaded. Returns ok false with the reason when there is none. The Director cannot add music itself. Call it only when the visitor asks to time the video to the music.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: SiteActions.snapToBeat,
    };
  }

  static snapToBeat() {
    const page = editor();
    return page ? page.snapToBeat() : NO_EDITOR;
  }

  static playPreviewAction() {
    return {
      name: "play_preview",
      description: "Play the preview on the page from the start, so the visitor can watch the fly-through. Changes nothing in the project. Returns the video length in seconds. Call it only when the visitor asks to watch or play it.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: SiteActions.playPreview,
    };
  }

  static playPreview() {
    const page = editor();
    return page ? page.playPreview() : NO_EDITOR;
  }

  static undoAction() {
    return {
      name: "undo_director_change",
      description: "Put the project back as it was before the Director's last change (trip, look or titles). Call it only when the visitor asks to undo. Returns the restored stops, or ok false when there is nothing to undo.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: SiteActions.undo,
    };
  }

  static undo() {
    const page = editor();
    return page ? page.undo() : NO_EDITOR;
  }

  static buildEditorLinkAction(o) {
    return {
      name: "build_editor_link",
      description: "Make a MapMotion editor link for a trip: opening it shows the trip ready to preview and export, with no account. Changes nothing. Use coordinates only from website_search_places. Returns the link, or ok false with a reason.",
      effect: "read",
      inputSchema: SiteActions.linkSchema(o),
      execute: SiteActions.buildEditorLink,
    };
  }

  /**
   * The link tool's input, shared with the action bridge so other sites' agents get
   * the same tool.
   *
   * :param o: The option lists from options().
   * :return: The JSON Schema.
   */
  static linkSchema(o) {
    return {
      type: "object",
      additionalProperties: false,
      required: ["stops"],
      properties: {
        stops: {
          type: "array",
          minItems: 2,
          maxItems: 12,
          description: "The stops in travel order.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "lng", "lat"],
            properties: {
              name: { type: "string", minLength: 1, maxLength: 60, description: "The label shown on the map." },
              lng: { type: "number", minimum: -180, maximum: 180, description: "Longitude from website_search_places." },
              lat: { type: "number", minimum: -85, maximum: 85, description: "Latitude from website_search_places." },
            },
          },
        },
        legModes: {
          type: "array",
          maxItems: 11,
          description: "How to travel each leg, one per gap between stops. Missing legs fly.",
          items: { type: "string", enum: Object.keys(MODE_CODES) },
        },
        format: { type: "string", enum: [...LINK_FORMATS], description: "16x9, 9x16 or 1x1. Default 16x9." },
        styleId: { type: "string", enum: [...LINK_STYLES], description: "Map style. Default liberty." },
      },
    };
  }

  static buildEditorLink(args) {
    return buildEditorLink(args, new URL("../", import.meta.url).origin);
  }

  static exportVideoAction() {
    return {
      name: "export_video",
      description: "Start rendering the current project as a video file in the browser (MP4 or WebM, or GIF). The browser asks the visitor to confirm first. Rendering takes about as long as the video plays, and the editor is busy meanwhile. Call it only when the visitor asks to export or render. Returns once rendering has started; the Export panel shows progress and a Download button when it is done, and website_get_project reports lastExport afterwards. Do not say the video is finished.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          format: { type: "string", enum: ["video", "gif"], description: "video (MP4 or WebM, with the soundtrack) or gif (no sound). Default video." },
        },
      },
      execute: SiteActions.exportVideo,
    };
  }

  static async exportVideo(args) {
    const page = editor();
    return page ? page.exportVideo(args) : NO_EDITOR;
  }
}

export { SiteActions };

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
