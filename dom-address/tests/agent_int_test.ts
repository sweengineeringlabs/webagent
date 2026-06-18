// Integration tests for `DomAgent`.
//
// Exercises sequences of methods (load → validate → action-stub, drift
// detection round-trips, state transitions) that the unit tests in
// `agent_runtime_test.ts` cover only in isolation. Uses a stub Page so the
// suite runs without a real browser — same pattern as the unit tests.
//
// Run:  bun tests/agent_int_test.ts
//   or  node --import tsx tests/agent_int_test.ts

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

// ── stub Page used by every integration scenario ────────────────────────
//
// The agent reaches into Page only via `page.evaluate(js)` — for the
// XHR-fetch path in load() (URL form) and for scanLiveDom(). Every test
// preloads the JSON the agent will see for each call. Cast through `any`
// so the test file does not depend on the real browser-sdk module graph.

interface StubPage {
  evaluate(js: string): string;
  cdp: any;
  // Test-only: replace the queue of evaluate() responses for the next call.
  __setEvaluateResponse(json: string): void;
}

function makeStub(): StubPage {
  let nextResponse: string = "";
  let stub: StubPage = {
    evaluate(_js: string): string {
      let out: string = nextResponse;
      nextResponse = "";
      return out;
    },
    cdp: {},
    __setEvaluateResponse(json: string): void {
      nextResponse = json;
    },
  };
  return stub;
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

// ── 1. load() → validateLoadedMap() → validate(required) full pre-flight

console.log("\n[load → validateLoadedMap → validate]");

console.log("\n1. clean map: every step succeeds");
{
  let stub = makeStub();
  let agent = new DomAgent(stub as any, "int-test");
  let json: string = JSON.stringify(makeMap({
    "agentic:checkout:cart:total": "span",
    "agentic:checkout:cart:button": "button",
  }));
  let loadErr: string = agent.load(json);
  assertEq(loadErr, "", "load() returns empty");
  let grammarErrs: string[] = agent.validateLoadedMap();
  assertEq(grammarErrs, [], "validateLoadedMap() reports no errors");
  let missing: string[] = agent.validate(["agentic:checkout:cart:button"]);
  assertEq(missing, [], "validate() finds the required id");
}

console.log("\n2. validate() reports missing required ids before any action runs");
{
  let stub = makeStub();
  let agent = new DomAgent(stub as any, "int-test");
  agent.load(JSON.stringify(makeMap({ "agentic:checkout:cart:button": "button" })));
  let missing: string[] = agent.validate([
    "agentic:checkout:cart:button",                     // present
    "agentic:checkout:cart:nonexistent",                // V5 miss
    "agentic:CheckOut:cart:capitalised",                // V2 miss (uppercase)
  ]);
  assertEq(missing.length, 2, "two ids fail pre-flight");
  // The first failure is the unknown-id; the second is the grammar violation.
  assert(missing[0].indexOf("nonexistent") >= 0, "unknown id reported");
  assert(missing[1].indexOf("capitalised") >= 0,  "grammar violation reported");
}

// ── 2. strict-mode load() integrates the grammar + DOM checks ───────────

console.log("\n[load(opts) integration]");

console.log("\n1. strictGrammar with bad map prevents subsequent action validation from passing");
{
  let stub = makeStub();
  let agent = new DomAgent(stub as any, "int-test");
  let bad: string = JSON.stringify({
    app: "agentic", version: "1.0.0", schema: "1", generated: "t",
    elements: { "agentic:checkout:Cart:item": { type: "span", feature: "checkout", component: "Cart", file: "" } },
  });
  let err: string = agent.load(bad, { strictGrammar: true });
  assert(err.indexOf("strictGrammar") >= 0, "strict load rejects with strictGrammar tag");

  // Subsequent validate() with a valid-grammar id must report 'not loaded' —
  // strict reject is total. (We use a known-good id here so the V1/V2 checks
  // pass and we exercise the not-loaded branch specifically.)
  let missing: string[] = agent.validate(["agentic:x:y:z"]);
  assert(missing.length === 1 && missing[0].indexOf("not loaded") >= 0,
         "validate() after strict reject reports 'not loaded' for grammar-valid ids");
}

console.log("\n2. strictDom with matching DOM scan accepts the load");
{
  let stub = makeStub();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total": "span",
    "agentic:checkout:cart:button": "button",
  });
  // The agent will call evaluate() inside load(opts.strictDom)→scanLiveDom();
  // pre-load the canned response so the scan returns a map matching declared.
  stub.__setEvaluateResponse(JSON.stringify({
    app: "agentic", version: "0.0.0-observed", schema: "1", generated: "runtime",
    elements: declared.elements,
  }));
  let agent = new DomAgent(stub as any, "int-test");
  let err: string = agent.load(JSON.stringify(declared), { strictDom: true });
  assertEq(err, "", "matching DOM scan accepts strictDom load");
}

console.log("\n3. strictDom with drifted DOM scan rejects the load");
{
  let stub = makeStub();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":   "span",
    "agentic:checkout:cart:button": "button",
  });
  // Observed map is missing one element and adds one stale element.
  let observed: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":   "span",
    "agentic:checkout:cart:rogue":   "div",
  });
  stub.__setEvaluateResponse(JSON.stringify(observed));
  let agent = new DomAgent(stub as any, "int-test");
  let err: string = agent.load(JSON.stringify(declared), { strictDom: true });
  assert(err.indexOf("strictDom") >= 0, "drift rejected with strictDom tag");
  assert(err.indexOf("missingInDom=1") >= 0, "missingInDom count reported");
  assert(err.indexOf("missingInMap=1") >= 0, "missingInMap count reported");
}

// ── 3. scanLiveDom + diffMaps round-trip ────────────────────────────────

console.log("\n[scanLiveDom + diffMaps round-trip]");

console.log("\n1. scanLiveDom feeding diffMaps reports identical observation as 0-drift");
{
  let stub = makeStub();
  let declared: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":  "span",
    "agentic:checkout:cart:button": "button",
  });
  stub.__setEvaluateResponse(JSON.stringify({
    app: "agentic", version: "0.0.0-observed", schema: "1", generated: "runtime",
    elements: declared.elements,
  }));
  let agent = new DomAgent(stub as any, "int-test");
  let observed: DomAddressMap = agent.scanLiveDom();
  let diff = DomAgent.diffMaps(declared, observed);
  assertEq(diff.missingInDom, [], "no drift after identical scan");
  assertEq(diff.missingInMap, [], "no extra ids");
  assertEq(diff.matched.length, 2, "all entries matched");
}

console.log("\n2. scanLiveDom on empty page yields an empty map (no spurious entries)");
{
  let stub = makeStub();
  // No elements found → query returns empty map.
  stub.__setEvaluateResponse(JSON.stringify({
    app: "", version: "0.0.0-observed", schema: "1", generated: "runtime", elements: {},
  }));
  let agent = new DomAgent(stub as any, "int-test");
  let observed: DomAddressMap = agent.scanLiveDom();
  assertEq(Object.keys(observed.elements), [], "empty page → empty elements");
  assertEq(observed.app, "", "empty page → empty app field");
}

// ── 4. State transitions: rejected load does not poison the next attempt

console.log("\n[state transitions]");

console.log("\n1. failed load() does not stick — next valid load() succeeds");
{
  let stub = makeStub();
  let agent = new DomAgent(stub as any, "int-test");
  let bad: string = "this-is-not-json";
  let err1: string = agent.load(bad);
  assert(err1 !== "", "bad json rejected");
  let good: string = JSON.stringify(makeMap({ "agentic:x:y:z": "div" }));
  let err2: string = agent.load(good);
  assertEq(err2, "", "subsequent valid load succeeds");
  assertEq(agent.elementCount(), 1, "agent now reflects the new map");
}

console.log("\n2. unsupported schema version is rejected and agent stays unloaded");
{
  let stub = makeStub();
  let agent = new DomAgent(stub as any, "int-test");
  let v2: string = JSON.stringify({
    app: "agentic", version: "1.0.0", schema: "2", generated: "t", elements: {},
  });
  let err: string = agent.load(v2);
  assert(err.indexOf("schema version") >= 0, "schema version mismatch is reported");
  let errs: string[] = agent.validateLoadedMap();
  assert(errs.length === 1 && errs[0].indexOf("not loaded") >= 0,
         "validate after rejected load reports not-loaded");
}

console.log("\n");
console.log(_passed + " passed, " + _failed + " failed");
if (_failed > 0) process.exit(1);
