// Regression coverage for shadow-piercing DDAS id resolution (issue #1).
//
// No real browser needed: shadow_query.ts's exports are pure JS-expression
// builders, so we execute the generated expressions against a hand-built
// mock DOM (light tree + open shadow roots, nested, plus a closed shadow
// root) via `new Function`, and separately confirm Element/Locator — the
// two call sites DomAgent's action surface (click/fill/select/check/assert/
// hover/focus) actually goes through — embed the shadow-piercing expression
// instead of a bare document.querySelector.
//
// Run:  bun tests/shadow_query_test.ts

import { shadowPiercingQueryExpr, shadowPiercingQueryAllExpr } from "../shadow_query";
import { Element } from "../element";
import { Locator } from "../locator";
import { CdpClient } from "../cdp_client";

let passed: number = 0;
let failed: number = 0;

function assert(condition: boolean, msg: string): void {
  if (condition) {
    passed = passed + 1;
  } else {
    failed = failed + 1;
    console.log("  FAIL: " + msg);
  }
}

// ---------------------------------------------------------------------------
// 1. Mock DOM — light tree + open shadow roots (nested) + one closed root
// ---------------------------------------------------------------------------

function mockEl(tag: string, ddasId: string | null, shadowRoot: any) {
  return {
    tagName: tag,
    ddasId,
    shadowRoot,
    getAttribute(name: string) { return name === "data-ddas-id" ? this.ddasId : null; },
    getBoundingClientRect() { return { x: 1, y: 2, width: 30, height: 40 }; },
  };
}

function matches(el: any, sel: string) {
  let m = /^\[data-ddas-id='([^']+)'\]$/.exec(sel);
  if (!m) return false;
  return el.ddasId === m[1];
}

function makeShadowRoot(children: any[]) {
  return {
    __children: children,
    querySelector(sel: string) {
      for (let c of this.__children) { if (matches(c, sel)) return c; }
      return null;
    },
    querySelectorAll(sel: string) {
      if (sel === "*") return this.__children;
      return this.__children.filter((c: any) => matches(c, sel));
    },
  };
}

let deepTarget = mockEl("SPAN", "deep-target", null);
let shadowHost2 = mockEl("DIV", null, null);
shadowHost2.shadowRoot = makeShadowRoot([deepTarget]);

let target = mockEl("BUTTON", "target", null);
let shadowHost1 = mockEl("DIV", null, null);
shadowHost1.shadowRoot = makeShadowRoot([target, shadowHost2]);

let unreachable = mockEl("SPAN", "unreachable", null);
let closedHost = mockEl("DIV", null, null);
closedHost.shadowRoot = null; // real closed shadow roots expose shadowRoot === null

let lightDirect = mockEl("A", "light-direct", null);
let lightHost = mockEl("DIV", null, null);
let allNodes = [lightHost, shadowHost1, closedHost, lightDirect];

let mockDocument = {
  querySelector(sel: string) {
    for (let c of allNodes) { if (matches(c, sel)) return c; }
    return null;
  },
  querySelectorAll(sel: string) {
    if (sel === "*") return allNodes;
    return allNodes.filter((c) => matches(c, sel));
  },
};

function runExpr(expr: string): unknown {
  return new Function("document", "return (" + expr + ");")(mockDocument);
}

// ---------------------------------------------------------------------------
// 2. shadowPiercingQueryExpr — traversal correctness
// ---------------------------------------------------------------------------

console.log("1. shadowPiercingQueryExpr traversal");
assert(runExpr(shadowPiercingQueryExpr("[data-ddas-id='light-direct']")) === lightDirect,
  "existing light-DOM resolution is unchanged (no regression)");
assert(runExpr(shadowPiercingQueryExpr("[data-ddas-id='target']")) === target,
  "finds element in a single open shadow root");
assert(runExpr(shadowPiercingQueryExpr("[data-ddas-id='deep-target']")) === deepTarget,
  "finds element nested shadow-in-shadow");
assert(runExpr(shadowPiercingQueryExpr("[data-ddas-id='does-not-exist']")) === null,
  "absent id returns null (no false positive)");
assert(runExpr(shadowPiercingQueryExpr("[data-ddas-id='unreachable']")) === null,
  "closed-mode shadow root is not traversed");

console.log("2. shadowPiercingQueryAllExpr traversal");
let allMatches = runExpr(shadowPiercingQueryAllExpr("[data-ddas-id='target']")) as any[];
assert(allMatches.length === 1 && allMatches[0] === target,
  "queryAll finds the shadow-nested match");

// ---------------------------------------------------------------------------
// 3. Element — every selector-resolution method must use the shadow-piercing
//    expression, not a bare document.querySelector (this is what click/fill/
//    focus/check/etc. actually execute against a live page).
// ---------------------------------------------------------------------------

console.log("3. Element wiring");
{
  let capturedJs: string[] = [];
  let fakeCdp: any = {
    lastError: "",
    evaluate(js: string) { capturedJs.push(js); return "ok"; },
  };
  let el = new Element(fakeCdp, 0, "", "[data-ddas-id='foo']");
  let methodCalls: Array<[string, () => void]> = [
    ["focus", () => el.focus()],
    ["fill", () => el.fill("x")],
    ["clear", () => el.clear()],
    ["check", () => el.check()],
    ["uncheck", () => el.uncheck()],
    ["selectOption", () => el.selectOption("x")],
    ["textContent", () => el.textContent()],
    ["innerText", () => el.innerText()],
    ["innerHTML", () => el.innerHTML()],
    ["inputValue", () => el.inputValue()],
    ["getAttribute", () => el.getAttribute("id")],
    ["getProperty", () => el.getProperty("value")],
    ["isVisible", () => el.isVisible()],
    ["isEnabled", () => el.isEnabled()],
    ["isChecked", () => el.isChecked()],
  ];
  for (let [name, invoke] of methodCalls) {
    capturedJs.length = 0;
    invoke();
    let js = capturedJs[0];
    let usesShadowHelper = js.indexOf("host.shadowRoot") !== -1 && js.indexOf("search(document)") !== -1;
    let hasBareQuerySelector = /var el = document\.querySelector\(/.test(js);
    assert(usesShadowHelper && !hasBareQuerySelector, "Element." + name + "() resolves via shadow-piercing expression");
  }
}

// ---------------------------------------------------------------------------
// 4. Locator — forId's no-filter resolve() path and count() (what DomAgent's
//    click/fill/hover/focus/assert actually use) must be shadow-piercing.
//    The filtered/complex case is a documented, deliberate exception.
// ---------------------------------------------------------------------------

console.log("4. Locator wiring");
{
  let capturedJs = "";
  let fakeCdp: any = { lastError: "", evaluate(js: string) { capturedJs = js; return "ok"; } };
  Locator.forId(fakeCdp, "foo").resolve();
  assert(capturedJs.indexOf("host.shadowRoot") !== -1 && capturedJs.indexOf("search(document)") !== -1,
    "Locator.resolve() no-filter case resolves via shadow-piercing expression");
  assert(!/var el = document\.querySelector\(/.test(capturedJs),
    "Locator.resolve() no-filter case no longer uses a bare querySelector");
}
{
  let capturedJs = "";
  let fakeCdp: any = { lastError: "", evaluate(js: string) { capturedJs = js; return "0"; } };
  Locator.forId(fakeCdp, "foo").count();
  assert(capturedJs.indexOf("host.shadowRoot") !== -1 && capturedJs.indexOf("search(document)") !== -1,
    "Locator.count() resolves via shadow-piercing queryAll expression");
}
{
  let capturedJs = "";
  let fakeCdp: any = { lastError: "", evaluate(js: string) { capturedJs = js; return "null"; } };
  Locator.forId(fakeCdp, "foo").filterHasText("bar").resolve();
  assert(/var all = document\.querySelectorAll\(/.test(capturedJs),
    "Locator's filtered case remains light-DOM-only (documented gap, not silently half-fixed)");
}

// ---------------------------------------------------------------------------
// 5. CdpClient.getBoundingRect — backs Element.click()/hover()/dblclick()
//    (via boundingBox()), NOT just existence-check-style lookups. This is
//    the piece that makes AC1 ("click ... successfully resolve") true for
//    click/hover specifically, as opposed to fill/check/etc. which resolve
//    via cdp.evaluate() directly and were already covered above.
// ---------------------------------------------------------------------------

console.log("5. CdpClient.getBoundingRect (click/hover path)");
{
  let cdp = new CdpClient("", "", "");
  // Override the native-FFI evaluate() with one that runs the generated JS
  // against the same mock DOM used above — real getBoundingRect() code path,
  // fake transport.
  (cdp as any).evaluate = function (js: string): string {
    return new Function("document", "return (" + js + ");")(mockDocument);
  };

  let foundBox = cdp.getBoundingRect("[data-ddas-id='target']");
  assert(foundBox.width === 30 && foundBox.height === 40,
    "getBoundingRect resolves a shadow-nested element's box (backs click/hover)");

  let deepBox = cdp.getBoundingRect("[data-ddas-id='deep-target']");
  assert(deepBox.width === 30 && deepBox.height === 40,
    "getBoundingRect resolves shadow-in-shadow (backs click/hover at any nesting depth)");

  cdp.lastError = "";
  let missingBox = cdp.getBoundingRect("[data-ddas-id='does-not-exist']");
  assert(missingBox.width === 0 && missingBox.height === 0 && cdp.lastError !== "",
    "getBoundingRect still reports not-found for a genuinely absent id (no false positive)");
}

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exit(1);
