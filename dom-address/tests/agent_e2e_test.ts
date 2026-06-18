// End-to-end DDAS tests for `DomAgent`.
//
// Exercises the full session lifecycle (URL fetch → schema check → grammar
// check → DOM scan → drift detection → action pre-flight) against a
// stubbed Page that simulates the browser's responses to `evaluate()`.
// Without a real browser, this is the closest the test suite gets to a
// production session — full code path, full method graph, real JSON I/O.
//
// The unit tests in `agent_runtime_test.ts` exercise pure functions; the
// integration tests in `agent_int_test.ts` cover sequenced method calls;
// the fixture tests in `agent_fixture_test.ts` verify the producer/runtime
// contract on real cli output. This file is the closing layer: end-to-end
// over the whole session lifecycle.
//
// Run:  bun tests/agent_e2e_test.ts

import { DomAgent } from "../src/agent";
import { DomAddressMap } from "../src/types";

let _passed: number = 0;
let _failed: number = 0;

function assert(cond: boolean, msg: string): void {
  if (cond) { _passed = _passed + 1; console.log("  PASS:", msg); }
  else      { _failed = _failed + 1; console.error("  FAIL:", msg); }
}

function assertEq<T>(actual: T, expected: T, msg: string): void {
  let ok: boolean = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    console.error("    actual:  ", JSON.stringify(actual));
    console.error("    expected:", JSON.stringify(expected));
  }
  assert(ok, msg);
}

// ── full-fidelity stub Page ─────────────────────────────────────────────
//
// The agent's only Page touchpoint is `page.evaluate(js)`. Two real
// scenarios drive distinct evaluate() calls:
//   1. load(URL)  — XHR fetch returning the map JSON
//   2. scanLiveDom() — querySelectorAll('[data-ddas-id]') → JSON map
//
// `ScriptedPage` matches each evaluate() call against the JS payload's
// fingerprint and returns the canned response, so a single test can drive
// the agent through both paths in sequence.

interface ScriptedPage {
  evaluate(js: string): string;
  cdp: any;
  __scriptResponse(matcher: (js: string) => boolean, response: string): void;
}

function makeScripted(): ScriptedPage {
  let scripts: { matcher: (js: string) => boolean; response: string }[] = [];
  let page: ScriptedPage = {
    evaluate(js: string): string {
      // First-match-wins; tests register narrower matchers first.
      for (let i = 0; i < scripts.length; i = i + 1) {
        if (scripts[i].matcher(js)) return scripts[i].response;
      }
      return "";
    },
    cdp: {},
    __scriptResponse(matcher: (js: string) => boolean, response: string): void {
      scripts.push({ matcher: matcher, response: response });
    },
  };
  return page;
}

function makeMap(elements: { [id: string]: string }): DomAddressMap {
  let out: DomAddressMap = {
    app: "agentic", version: "1.0.0", schema: "1", generated: "test", elements: {},
  };
  let ids: string[] = Object.keys(elements);
  let i: number = 0;
  while (i < ids.length) {
    let id: string = ids[i];
    let parts: string[] = id.split(":");
    out.elements[id] = {
      type: elements[id],
      feature: parts[1] || "",
      component: parts[2] || "",
      file: "",
    };
    i = i + 1;
  }
  return out;
}

// ── Scenario 1: URL load → grammar pre-flight → required-id check ───────

console.log("\n[E2E: URL fetch → grammar → pre-flight]");

console.log("\n1. URL load + strictGrammar + validate(required) — full happy path");
{
  let page = makeScripted();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":  "span",
    "agentic:checkout:cart:button": "button",
    "agentic:checkout:cart:input":  "input",
  });
  // Match the XHR JS fingerprint by matching on a substring it must contain.
  page.__scriptResponse(
    (js) => js.indexOf("XMLHttpRequest") >= 0,
    JSON.stringify(declared)
  );

  let agent = new DomAgent(page as any, "e2e-bot");
  let err: string = agent.load("/dom-address-map.json", { strictGrammar: true });
  assertEq(err, "", "URL load + strictGrammar accepts the producer-shaped map");

  let missing: string[] = agent.validate([
    "agentic:checkout:cart:button",
    "agentic:checkout:cart:input",
  ]);
  assertEq(missing, [], "every required id is present after load");

  // Sanity: an action method's pre-flight V5 (id-in-map) check would also
  // pass for any of these ids, but we cannot exercise click() / fill()
  // without a real Locator — covered by the producer-side e2e suite.
  let unknownCheck: string[] = agent.validate(["agentic:checkout:cart:ghost"]);
  assertEq(unknownCheck.length, 1, "an unknown id surfaces in pre-flight");
}

// ── Scenario 2: load + scanLiveDom + diffMaps — drift detection cycle ──

console.log("\n[E2E: load → scanLiveDom → diffMaps]");

console.log("\n1. perfect alignment — declared and scanned maps match");
{
  let page = makeScripted();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":  "span",
    "agentic:checkout:cart:button": "button",
  });
  page.__scriptResponse(
    (js) => js.indexOf("XMLHttpRequest") >= 0,
    JSON.stringify(declared)
  );
  page.__scriptResponse(
    (js) => js.indexOf("data-ddas-id") >= 0,
    JSON.stringify({
      app: "agentic", version: "0.0.0-observed", schema: "1", generated: "runtime",
      elements: declared.elements,
    })
  );

  let agent = new DomAgent(page as any, "e2e-bot");
  agent.load("/dom-address-map.json");
  let observed: DomAddressMap = agent.scanLiveDom();
  let diff = DomAgent.diffMaps(agent.getMap(), observed);
  assertEq(diff.missingInDom, [], "no declared-only ids after a clean scan");
  assertEq(diff.missingInMap, [], "no observed-only ids after a clean scan");
  assertEq(diff.typeMismatches, [], "no type drift");
  assertEq(diff.matched.length, 2, "every id appears in both buckets");
}

console.log("\n2. partial drift — one element vanishes, one appears, one changes type");
{
  let page = makeScripted();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":   "span",
    "agentic:checkout:cart:button": "button",
    "agentic:checkout:cart:vanish":  "div",
  });
  let observed: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":   "span",
    "agentic:checkout:cart:button":  "a",        // type changed
    "agentic:checkout:cart:appear":  "section",  // newly present
  });
  page.__scriptResponse(
    (js) => js.indexOf("XMLHttpRequest") >= 0,
    JSON.stringify(declared)
  );
  page.__scriptResponse(
    (js) => js.indexOf("data-ddas-id") >= 0,
    JSON.stringify(observed)
  );

  let agent = new DomAgent(page as any, "e2e-bot");
  agent.load("/dom-address-map.json");
  let scan: DomAddressMap = agent.scanLiveDom();
  let diff = DomAgent.diffMaps(agent.getMap(), scan);

  assertEq(diff.missingInDom, ["agentic:checkout:cart:vanish"],
           "vanished element reported in missingInDom");
  assertEq(diff.missingInMap, ["agentic:checkout:cart:appear"],
           "appeared element reported in missingInMap");
  assertEq(diff.typeMismatches.length, 1, "one type drift detected");
  assertEq(diff.typeMismatches[0].id,       "agentic:checkout:cart:button", "type-drift id captured");
  assertEq(diff.typeMismatches[0].declared, "button",                       "declared type captured");
  assertEq(diff.typeMismatches[0].observed, "a",                            "observed type captured");
}

// ── Scenario 3: strictDom integrates the full lifecycle into one call ──

console.log("\n[E2E: load(strictDom) — single call enforces drift-free start]");

console.log("\n1. strictDom = true with matching DOM — load succeeds");
{
  let page = makeScripted();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total": "span",
  });
  page.__scriptResponse(
    (js) => js.indexOf("XMLHttpRequest") >= 0,
    JSON.stringify(declared)
  );
  page.__scriptResponse(
    (js) => js.indexOf("data-ddas-id") >= 0,
    JSON.stringify({
      app: "agentic", version: "0.0.0-observed", schema: "1", generated: "runtime",
      elements: declared.elements,
    })
  );

  let agent = new DomAgent(page as any, "e2e-bot");
  let err: string = agent.load("/dom-address-map.json", { strictDom: true });
  assertEq(err, "", "matching DOM scan accepts the strict load");
}

console.log("\n2. strictDom = true with drifted DOM — load fails with diagnostic");
{
  let page = makeScripted();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":   "span",
    "agentic:checkout:cart:button":  "button",
  });
  let observed: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":   "span",
    // button vanished, rogue appeared.
    "agentic:checkout:cart:rogue":   "span",
  });
  page.__scriptResponse(
    (js) => js.indexOf("XMLHttpRequest") >= 0,
    JSON.stringify(declared)
  );
  page.__scriptResponse(
    (js) => js.indexOf("data-ddas-id") >= 0,
    JSON.stringify(observed)
  );

  let agent = new DomAgent(page as any, "e2e-bot");
  let err: string = agent.load("/dom-address-map.json", { strictDom: true });
  assert(err.indexOf("strictDom") >= 0, "error tagged strictDom");
  assert(err.indexOf("missingInDom=1") >= 0, "missingInDom count surfaced");
  assert(err.indexOf("missingInMap=1") >= 0, "missingInMap count surfaced");

  // Critical: a strict-rejected load must leave the agent unloaded so the
  // next validate() / action returns a clean 'not loaded' error rather than
  // silently using a stale map.
  let preflight: string[] = agent.validate(["agentic:checkout:cart:total"]);
  assert(preflight.length === 1 && preflight[0].indexOf("not loaded") >= 0,
         "strict-rejected load leaves the agent unloaded for subsequent calls");
}

console.log("\n");
console.log(_passed + " passed, " + _failed + " failed");
if (_failed > 0) process.exit(1);
