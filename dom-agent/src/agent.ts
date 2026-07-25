import { CdpClient, Locator, Page, shadowPiercingQueryAllExpr } from "@sweengineeringlabs/browser-sdk";
import {
  DefaultDomProcessor,
  DdasMap, ActionResult, ActionLogEntry,
  ActionCondition, WaitCondition, LoadOptions, MapDiff,
  CLICK_TYPES, FILL_TYPES, SELECT_TYPES, CHECK_TYPES,
} from "@sweengineeringlabs/ddas";

export class DomAgent {
  private page: Page;
  private processor: DefaultDomProcessor;
  private agentId: string;
  private log: ActionLogEntry[];

  constructor(page: Page, agentId: string) {
    this.page = page;
    this.agentId = agentId;
    this.processor = new DefaultDomProcessor();
    this.log = [];
  }

  // ── Phase 1: Discovery ──────────────────────────────────────────────

  load(mapJsonOrUrl: string, opts?: LoadOptions): string {
    let json: string = mapJsonOrUrl;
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
    let err: string = this.processor.load(json, opts);
    if (err !== "") return err;

    if (opts !== undefined && opts.strictDom === true) {
      let observed: Record<string, string> = this.scanLiveDomTypes();
      let drift: MapDiff = DefaultDomProcessor.diffMaps(this.processor.getMap(), observed);
      let driftCount: number = drift.missingInDom.length
                             + drift.missingInMap.length
                             + drift.typeMismatches.length;
      if (driftCount > 0) {
        return "strictDom: declared map disagrees with live DOM — " +
               "missingInDom=" + drift.missingInDom.length +
               ", missingInMap=" + drift.missingInMap.length +
               ", typeMismatches=" + drift.typeMismatches.length;
      }
    }
    return "";
  }

  validate(requiredIds: string[]): string[]    { return this.processor.validate(requiredIds); }
  elementCount(): number                       { return this.processor.elementCount(); }
  getMap(): DdasMap                            { return this.processor.getMap(); }
  getActionLog(): ActionLogEntry[]             { return this.log; }
  validateLoadedMap(): string[]                { return this.processor.validateLoadedMap(); }

  // ── Runtime introspection ────────────────────────────────────────────

  scanLiveDomTypes(): Record<string, string> {
    let js: string =
      "(function() {" +
      "  var nodes = " + shadowPiercingQueryAllExpr("[data-ddas-id]") + ";" +
      "  var types = {};" +
      "  for (var i = 0; i < nodes.length; i++) {" +
      "    var el = nodes[i];" +
      "    var id = el.getAttribute('data-ddas-id');" +
      "    if (id) types[id] = el.tagName.toLowerCase();" +
      "  }" +
      "  return JSON.stringify(types);" +
      "})()";
    let json: string = this.page.evaluate(js);
    if (json === "" || json === "null" || json === "undefined") return {};
    try { return JSON.parse(json); } catch (_) { return {}; }
  }

  // ── Phase 3: Interaction ────────────────────────────────────────────

  click(id: string): ActionResult {
    let err: string = this.checkId(id, "click", CLICK_TYPES);
    if (err !== "") return this.fail(id, "click", err);
    let result: string = Locator.forId(this.page.cdp, id).click();
    return this.ok(id, "click", result);
  }

  fill(id: string, value: string): ActionResult {
    let err: string = this.checkId(id, "fill", FILL_TYPES);
    if (err !== "") return this.fail(id, "fill", err);
    let result: string = Locator.forId(this.page.cdp, id).fill(value);
    return this.ok(id, "fill", result);
  }

  select(id: string, value: string): ActionResult {
    let err: string = this.checkId(id, "select", SELECT_TYPES);
    if (err !== "") return this.fail(id, "select", err);
    let el: any = this.page.querySelector("[data-ddas-id='" + id + "']");
    if (el === null) return this.fail(id, "select", "element not rendered");
    let result: string = el.selectOption(value);
    return this.ok(id, "select", result);
  }

  check(id: string, checked: boolean): ActionResult {
    let err: string = this.checkId(id, "check", CHECK_TYPES);
    if (err !== "") return this.fail(id, "check", err);
    let el: any = this.page.querySelector("[data-ddas-id='" + id + "']");
    if (el === null) return this.fail(id, "check", "element not rendered");
    let result: string = checked ? el.check() : el.uncheck();
    return this.ok(id, "check", result);
  }

  hover(id: string): ActionResult {
    let errs: string[] = this.processor.validate([id]);
    if (errs.length > 0) return this.fail(id, "hover", errs[0]);
    let result: string = Locator.forId(this.page.cdp, id).resolve().hover();
    return this.ok(id, "hover", result);
  }

  focus(id: string): ActionResult {
    let errs: string[] = this.processor.validate([id]);
    if (errs.length > 0) return this.fail(id, "focus", errs[0]);
    let result: string = Locator.forId(this.page.cdp, id).resolve().focus();
    return this.ok(id, "focus", result);
  }

  assert(id: string, condition: ActionCondition, value?: string): ActionResult {
    let errs: string[] = this.processor.validate([id]);
    if (errs.length > 0) return this.fail(id, "assert", errs[0]);
    let selector: string = "[data-ddas-id='" + id + "']";

    if (condition === "exists") {
      let el: any = this.page.querySelector(selector);
      if (el === null) return this.fail(id, "assert", "element does not exist");
      return this.ok(id, "assert", "");
    }
    if (condition === "visible") {
      let vis: boolean = Locator.forId(this.page.cdp, id).resolve().isVisible();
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

  waitFor(id: string, condition: WaitCondition, timeoutMs?: number): ActionResult {
    let errs: string[] = this.processor.validate([id]);
    if (errs.length > 0) return this.fail(id, "waitFor", errs[0]);
    let timeout: number = timeoutMs !== undefined ? timeoutMs : 5000;
    let selector: string = "[data-ddas-id='" + id + "']";
    let el: any = this.page.waitForSelectorWithTimeout(selector, timeout);
    if (el === null) return this.fail(id, "waitFor", "timeout waiting for element");
    return this.ok(id, "waitFor", "");
  }

  screenshot(id?: string): string {
    if (id !== undefined) {
      let errs: string[] = this.processor.validate([id]);
      if (errs.length > 0) return "";
      return this.page.screenshotElement("[data-ddas-id='" + id + "']");
    }
    return this.page.screenshot();
  }

  textContent(id: string): string {
    let errs: string[] = this.processor.validate([id]);
    if (errs.length > 0) return "";
    return Locator.forId(this.page.cdp, id).resolve().textContent();
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private checkId(id: string, action: string, allowedTypes: string[]): string {
    let errs: string[] = this.processor.validate([id]);
    if (errs.length > 0) return errs[0];
    let type: string = this.processor.getMap().elements[id]?.type ?? "";
    if (allowedTypes.indexOf(type) === -1) {
      return "type mismatch: " + action + " requires " + allowedTypes.join("/") + ", got " + type + " (" + id + ")";
    }
    return "";
  }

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
