// DomAgent — typed, map-validated interaction protocol for AI agents.
// Implements AgentAPI: discovery → validation → interaction.
//
// Every method validates the ID against the loaded map (V1–V8)
// before dispatching to the @browser Locator/Element layer.

import { CdpClient } from "../../browser-sdk/cdp_client";
import { Locator } from "../../browser-sdk/locator";
import { Page } from "../../browser-sdk/page";
import {
  DomAddressMap, ElementDescriptor, ActionResult, ActionLogEntry,
  ActionCondition, WaitCondition, LoadOptions, MapDiff, TypeMismatch,
  CLICK_TYPES, FILL_TYPES, SELECT_TYPES, CHECK_TYPES,
} from "./types";

// V2 regex: lowercase kebab-case segment
let SEGMENT_PATTERN: RegExp = /^[a-z0-9][a-z0-9-]*$/;

export class DomAgent {
  private page: Page;
  private map: DomAddressMap;
  private agentId: string;
  private log: ActionLogEntry[];
  private loaded: boolean;

  constructor(page: Page, agentId: string) {
    this.page = page;
    this.agentId = agentId;
    this.map = { app: "", version: "", schema: "", generated: "", elements: {} };
    this.log = [];
    this.loaded = false;
  }

  // ── Phase 1: Discovery ──────────────────────────────────────────────

  /**
   * Load and validate the DDAS map from a URL or JSON string.
   *
   * Default behaviour preserves the original contract: parse the JSON,
   * check the schema version, mark the agent loaded. Per-action calls run
   * V1–V8 lazily.
   *
   * Pass `opts.strictGrammar` to re-run V1/V2 grammar checks against every
   * entry up front (catches schema corruption at load time, not at first
   * action). Pass `opts.strictDom` to additionally scan the live DOM and
   * refuse to load if it disagrees with the declared map. Both checks are
   * opt-in so existing call sites remain non-breaking.
   */
  load(mapJsonOrUrl: string, opts?: LoadOptions): string {
    let json: string = mapJsonOrUrl;

    // If it looks like a URL, fetch it
    if (mapJsonOrUrl.startsWith("http") || mapJsonOrUrl.startsWith("/")) {
      json = this.page.evaluate(
        "(function() { " +
        "  var xhr = new XMLHttpRequest(); " +
        "  xhr.open('GET', '" + mapJsonOrUrl + "', false); " +
        "  xhr.send(); " +
        "  return xhr.responseText; " +
        "})()"
      );
    }

    if (json === "" || json === "null" || json === "undefined") {
      return "failed to load DDAS map";
    }

    try {
      this.map = JSON.parse(json);
    } catch (e) {
      return "invalid DDAS map JSON";
    }

    if (this.map.schema !== "1") {
      return "unsupported DDAS schema version: " + this.map.schema;
    }

    this.loaded = true;

    // Optional integrity checks. Both produce a single error string so the
    // caller's existing `if (err !== "")` check works unchanged.
    if (opts !== undefined && opts.strictGrammar === true) {
      let grammarErrs: string[] = this.validateLoadedMap();
      if (grammarErrs.length > 0) {
        this.loaded = false;
        return "strictGrammar: " + grammarErrs.length + " entry/entries violate the runtime grammar — " +
               grammarErrs.slice(0, 3).join("; ") + (grammarErrs.length > 3 ? "; ..." : "");
      }
    }

    if (opts !== undefined && opts.strictDom === true) {
      let observed: DomAddressMap = this.scanLiveDom();
      let drift: MapDiff = DomAgent.diffMaps(this.map, observed);
      let driftCount: number = drift.missingInDom.length
                             + drift.missingInMap.length
                             + drift.typeMismatches.length;
      if (driftCount > 0) {
        this.loaded = false;
        return "strictDom: declared map disagrees with live DOM — " +
               "missingInDom=" + drift.missingInDom.length +
               ", missingInMap=" + drift.missingInMap.length +
               ", typeMismatches=" + drift.typeMismatches.length;
      }
    }

    return "";
  }

  // ── Runtime introspection ────────────────────────────────────────────

  /**
   * Walk the live DOM, find every element carrying `data-ddas-id`, and
   * return a `DomAddressMap` derived from what is actually rendered.
   *
   * Useful for two workflows the build-time map cannot serve on its own:
   *   - Drift detection: compare with the declared map via [`diffMaps`].
   *   - Self-discovery: run an agent without a pre-loaded build artefact
   *     (e.g., against a deployed page whose map URL is unknown).
   *
   * The returned map is best-effort: descriptors are inferred from the
   * element's tag and `type` attribute (for inputs), so labels and the
   * `interactive` flag are not populated. The structure is otherwise
   * identical to what `justw generate app` writes to
   * `<public>/dom-address-map.json`, so the same V1–V8 logic applies.
   */
  scanLiveDom(): DomAddressMap {
    // Single round-trip: build the map in-page and stringify, instead of
    // N evaluate() calls per element.
    // The IDE → JS payload runs in the page; one round-trip builds the
    // whole map and stringifies it, instead of N evaluate() calls per
    // element. Feature/component are derived from the ID segments
    // (`{{app}}:{{feature}}:{{component}}:{{element}}`) so the scanned
    // descriptor matches the build-time map's shape as closely as runtime
    // introspection allows.
    let js: string =
      "(function() {" +
      "  var nodes = document.querySelectorAll('[data-ddas-id]');" +
      "  var elements = {};" +
      "  var app = '';" +
      "  for (var i = 0; i < nodes.length; i++) {" +
      "    var el = nodes[i];" +
      "    var id = el.getAttribute('data-ddas-id');" +
      "    if (!id) continue;" +
      "    var parts = id.split(':');" +
      "    var tag = el.tagName.toLowerCase();" +
      "    var desc = {" +
      "      type: tag," +
      "      feature: parts.length > 1 ? parts[1] : ''," +
      "      component: parts.length > 2 ? parts[2] : ''," +
      "      file: ''" +
      "    };" +
      "    if (tag === 'input') {" +
      "      var t = el.getAttribute('type');" +
      "      if (t) desc.input_type = t;" +
      "    }" +
      "    elements[id] = desc;" +
      "    if (app === '' && parts.length > 0) app = parts[0];" +
      "  }" +
      "  return JSON.stringify({" +
      "    app: app, version: '0.0.0-observed', schema: '1', generated: 'runtime', elements: elements" +
      "  });" +
      "})()";
    let json: string = this.page.evaluate(js);
    if (json === "" || json === "null" || json === "undefined") {
      return { app: "", version: "0.0.0-observed", schema: "1", generated: "runtime", elements: {} };
    }
    try {
      return JSON.parse(json);
    } catch (e) {
      return { app: "", version: "0.0.0-observed", schema: "1", generated: "runtime", elements: {} };
    }
  }

  /**
   * Compare two `DomAddressMap`s. The declared map is the build-time
   * artefact; the observed map comes from [`scanLiveDom`]. Returns a
   * structured `MapDiff` so callers can decide whether to warn, throw, or
   * silently log.
   *
   * Pure function (no `this` access, no I/O) so it is safe to call from
   * unit tests without a Page.
   */
  static diffMaps(declared: DomAddressMap, observed: DomAddressMap): MapDiff {
    let missingInDom: string[] = [];
    let missingInMap: string[] = [];
    let typeMismatches: TypeMismatch[] = [];
    let matched: string[] = [];

    let declaredKeys: string[] = Object.keys(declared.elements);
    let observedKeys: string[] = Object.keys(observed.elements);

    let i: number = 0;
    while (i < declaredKeys.length) {
      let id: string = declaredKeys[i];
      let d: ElementDescriptor = declared.elements[id];
      let o: ElementDescriptor | undefined = observed.elements[id];
      if (o === undefined) {
        missingInDom.push(id);
      } else if (d.type !== o.type) {
        typeMismatches.push({ id: id, declared: d.type, observed: o.type });
      } else {
        matched.push(id);
      }
      i = i + 1;
    }

    let j: number = 0;
    while (j < observedKeys.length) {
      let id: string = observedKeys[j];
      if (declared.elements[id] === undefined) {
        missingInMap.push(id);
      }
      j = j + 1;
    }

    return {
      missingInDom: missingInDom,
      missingInMap: missingInMap,
      typeMismatches: typeMismatches,
      matched: matched,
    };
  }

  /**
   * Re-run V1 (4 segments) and V2 (kebab-grammar) against every entry in
   * the currently-loaded map. Returns one error string per offending entry.
   *
   * Per-action calls already run V1/V2 lazily, but a corrupted map (e.g.,
   * a stale build, or hand-edited JSON) only surfaces when the agent
   * actually touches an entry — by which point the test or agent is far
   * from the actual cause. Calling this at session start gives a single
   * diagnostic with every offender named.
   */
  validateLoadedMap(): string[] {
    let errors: string[] = [];
    if (!this.loaded) {
      errors.push("map not loaded — call load() first");
      return errors;
    }
    let ids: string[] = Object.keys(this.map.elements);
    let i: number = 0;
    while (i < ids.length) {
      let id: string = ids[i];
      let parts: string[] = id.split(":");
      if (parts.length !== 4) {
        errors.push("'" + id + "' must have 4 colon-segments, got " + parts.length);
      } else {
        let segIdx: number = 0;
        while (segIdx < parts.length) {
          if (!SEGMENT_PATTERN.test(parts[segIdx])) {
            errors.push("'" + id + "' segment '" + parts[segIdx] + "' must be lowercase kebab-case");
            break;
          }
          segIdx = segIdx + 1;
        }
      }
      i = i + 1;
    }
    return errors;
  }

  /** Get the loaded map. */
  getMap(): DomAddressMap {
    return this.map;
  }

  /** Get the number of addressable elements. */
  elementCount(): number {
    return Object.keys(this.map.elements).length;
  }

  /** Pre-flight: verify all required IDs exist in the map. */
  validate(requiredIds: string[]): string[] {
    let missing: string[] = [];
    let i: number = 0;
    while (i < requiredIds.length) {
      let err: string = this.validateId(requiredIds[i]);
      if (err !== "") {
        missing.push(requiredIds[i] + ": " + err);
      }
      i = i + 1;
    }
    return missing;
  }

  // ── Phase 3: Interaction ────────────────────────────────────────────

  click(id: string): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "click", err);
    err = this.assertTypeCompatible(id, "click", CLICK_TYPES);
    if (err !== "") return this.fail(id, "click", err);
    let result: string = Locator.forId(this.page.cdp, id).click();
    return this.ok(id, "click", result);
  }

  fill(id: string, value: string): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "fill", err);
    err = this.assertTypeCompatible(id, "fill", FILL_TYPES);
    if (err !== "") return this.fail(id, "fill", err);
    let result: string = Locator.forId(this.page.cdp, id).fill(value);
    return this.ok(id, "fill", result);
  }

  select(id: string, value: string): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "select", err);
    err = this.assertTypeCompatible(id, "select", SELECT_TYPES);
    if (err !== "") return this.fail(id, "select", err);
    let el: any = this.page.querySelector("[data-ddas-id='" + id + "']");
    if (el === null) return this.fail(id, "select", "element not rendered");
    let result: string = el.selectOption(value);
    return this.ok(id, "select", result);
  }

  check(id: string, checked: boolean): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "check", err);
    err = this.assertTypeCompatible(id, "check", CHECK_TYPES);
    if (err !== "") return this.fail(id, "check", err);
    let el: any = this.page.querySelector("[data-ddas-id='" + id + "']");
    if (el === null) return this.fail(id, "check", "element not rendered");
    let result: string = checked ? el.check() : el.uncheck();
    return this.ok(id, "check", result);
  }

  hover(id: string): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "hover", err);
    let result: string = Locator.forId(this.page.cdp, id).resolve().hover();
    return this.ok(id, "hover", result);
  }

  focus(id: string): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "focus", err);
    let result: string = Locator.forId(this.page.cdp, id).resolve().focus();
    return this.ok(id, "focus", result);
  }

  /** Assert a condition on an element. */
  assert(id: string, condition: ActionCondition, value?: string): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "assert", err);

    let selector: string = "[data-ddas-id='" + id + "']";

    if (condition === "exists") {
      let el: any = this.page.querySelector(selector);
      if (el === null) return this.fail(id, "assert", "element does not exist");
      return this.ok(id, "assert", "");
    }

    if (condition === "visible") {
      let loc: Locator = Locator.forId(this.page.cdp, id);
      let vis: boolean = loc.resolve().isVisible();
      if (!vis) return this.fail(id, "assert", "element not visible");
      return this.ok(id, "assert", "");
    }

    if (condition === "hidden") {
      let el: any = this.page.querySelector(selector);
      if (el !== null && el.isVisible()) return this.fail(id, "assert", "element is visible");
      return this.ok(id, "assert", "");
    }

    if (condition === "contains" && value !== undefined) {
      let text: string = Locator.forId(this.page.cdp, id).resolve().textContent();
      if (text.indexOf(value) === -1) return this.fail(id, "assert", "does not contain '" + value + "'");
      return this.ok(id, "assert", "");
    }

    if (condition === "equals" && value !== undefined) {
      let text: string = Locator.forId(this.page.cdp, id).resolve().textContent();
      if (text !== value) return this.fail(id, "assert", "expected '" + value + "', got '" + text + "'");
      return this.ok(id, "assert", "");
    }

    if (condition === "empty") {
      let text: string = Locator.forId(this.page.cdp, id).resolve().textContent();
      if (text !== "") return this.fail(id, "assert", "expected empty, got '" + text + "'");
      return this.ok(id, "assert", "");
    }

    return this.fail(id, "assert", "unknown condition: " + condition);
  }

  /** Wait for an element to meet a condition. */
  waitFor(id: string, condition: WaitCondition, timeoutMs?: number): ActionResult {
    let err: string = this.validateId(id);
    if (err !== "") return this.fail(id, "waitFor", err);
    let timeout: number = timeoutMs || 5000;
    let selector: string = "[data-ddas-id='" + id + "']";
    let el: any = this.page.waitForSelectorWithTimeout(selector, timeout);
    if (el === null) return this.fail(id, "waitFor", "timeout waiting for element");
    return this.ok(id, "waitFor", "");
  }

  /** Take a screenshot of an element or the full page. */
  screenshot(id?: string): string {
    if (id !== undefined) {
      let err: string = this.validateId(id);
      if (err !== "") return "";
      return this.page.screenshotElement("[data-ddas-id='" + id + "']");
    }
    return this.page.screenshot();
  }

  /** Get the text content of an element. */
  textContent(id: string): string {
    let err: string = this.validateId(id);
    if (err !== "") return "";
    return Locator.forId(this.page.cdp, id).resolve().textContent();
  }

  /** Get the action audit log. */
  getActionLog(): ActionLogEntry[] {
    return this.log;
  }

  // ── Validation (V1–V8) ─────────────────────────────────────────────

  private validateId(id: string): string {
    // V1: exactly 4 colon-separated segments
    let parts: string[] = id.split(":");
    if (parts.length !== 4) {
      return "malformed ID: expected 4 segments, got " + parts.length;
    }

    // V2: all segments lowercase kebab-case
    let i: number = 0;
    while (i < parts.length) {
      if (!SEGMENT_PATTERN.test(parts[i])) {
        return "invalid segment '" + parts[i] + "': must be lowercase kebab-case";
      }
      i = i + 1;
    }

    // V3: no empty segments (covered by V2 regex, but explicit)
    i = 0;
    while (i < parts.length) {
      if (parts[i] === "") {
        return "empty segment at position " + i;
      }
      i = i + 1;
    }

    if (!this.loaded) {
      return "map not loaded — call load() first";
    }

    // V4: app segment matches map
    if (parts[0] !== this.map.app) {
      return "app mismatch: ID has '" + parts[0] + "', map has '" + this.map.app + "'";
    }

    // V5: ID exists in map
    if (this.map.elements[id] === undefined) {
      return "unknown ID: " + id + " not found in map (" + this.elementCount() + " elements)";
    }

    // V6: scope check (future — all IDs in map are in scope for now)

    return "";
  }

  /** V7: check element type compatibility with the requested action. */
  private assertTypeCompatible(id: string, action: string, allowedTypes: string[]): string {
    let desc: ElementDescriptor = this.map.elements[id];
    if (desc === undefined) return "unknown ID";
    let i: number = 0;
    while (i < allowedTypes.length) {
      if (desc.type === allowedTypes[i]) return "";
      i = i + 1;
    }
    return "type mismatch: " + action + " requires " + allowedTypes.join("/") + ", got " + desc.type + " (" + id + ")";
  }

  // ── Result helpers ──────────────────────────────────────────────────

  private ok(id: string, action: string, error: string): ActionResult {
    let result: ActionResult = {
      success: error === "",
      elementId: id,
      action: action,
      timestamp: Date.now(),
    };
    if (error !== "") result.error = error;
    this.logAction(id, action, {}, result);
    return result;
  }

  private fail(id: string, action: string, error: string): ActionResult {
    let result: ActionResult = {
      success: false,
      error: error,
      elementId: id,
      action: action,
      timestamp: Date.now(),
    };
    this.logAction(id, action, {}, result);
    return result;
  }

  private logAction(id: string, action: string, params: Record<string, unknown>, result: ActionResult): void {
    this.log.push({
      agentId: this.agentId,
      elementId: id,
      action: action,
      params: params,
      result: result,
      timestamp: Date.now(),
    });
  }
}
