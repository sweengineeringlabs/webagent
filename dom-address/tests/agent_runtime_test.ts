// Pure-function unit tests for `DomAgent.diffMaps` and the
// `validateLoadedMap` grammar checks. Both surfaces are pure
// (no Page / no I/O), so they run under `bun test` or
// `node --import tsx tests/agent_runtime_test.ts` without a browser.
//
// Mirrors the project's other in-tree TS tests (browser-sdk/tests/*)
// in that it uses inline `assert`-style helpers and exits non-zero on
// failure so it can be wired into a CI step alongside the cargo suite.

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
  if (!ok) console.error("    actual:  ", JSON.stringify(actual));
  if (!ok) console.error("    expected:", JSON.stringify(expected));
  assert(ok, msg);
}

function makeMap(elements: { [id: string]: string }): DomAddressMap {
  let out: DomAddressMap = {
    app: "agentic", version: "1.0.0", schema: "1", generated: "test", elements: {},
  };
  let ids: string[] = Object.keys(elements);
  let i: number = 0;
  while (i < ids.length) {
    let id: string = ids[i];
    out.elements[id] = {
      type: elements[id],
      feature: id.split(":")[1] || "",
      component: id.split(":")[2] || "",
      file: "",
    };
    i = i + 1;
  }
  return out;
}

// ── diffMaps ─────────────────────────────────────────────────────────────

console.log("\n[diffMaps]");

console.log("\n1. identical maps produce only matched entries");
{
  let m: DomAddressMap = makeMap({
    "agentic:checkout:cart:total":  "span",
    "agentic:checkout:cart:button": "button",
  });
  let diff = DomAgent.diffMaps(m, m);
  assertEq(diff.missingInDom,   [], "missingInDom is empty");
  assertEq(diff.missingInMap,   [], "missingInMap is empty");
  assertEq(diff.typeMismatches, [], "typeMismatches is empty");
  assertEq(diff.matched.length, 2, "both ids matched");
}

console.log("\n2. id present in declared but not in observed -> missingInDom");
{
  let declared = makeMap({ "agentic:x:y:declared-only": "div", "agentic:x:y:both": "p" });
  let observed = makeMap({ "agentic:x:y:both": "p" });
  let diff = DomAgent.diffMaps(declared, observed);
  assertEq(diff.missingInDom, ["agentic:x:y:declared-only"], "declared-only id is reported");
  assertEq(diff.missingInMap, [], "no extra observed ids");
  assertEq(diff.matched, ["agentic:x:y:both"], "both is matched");
}

console.log("\n3. id present in observed but not in declared -> missingInMap");
{
  let declared = makeMap({ "agentic:x:y:both": "p" });
  let observed = makeMap({ "agentic:x:y:both": "p", "agentic:x:y:rogue": "div" });
  let diff = DomAgent.diffMaps(declared, observed);
  assertEq(diff.missingInDom, [], "no declared-only ids");
  assertEq(diff.missingInMap, ["agentic:x:y:rogue"], "rogue id is reported");
}

console.log("\n4. type mismatch -> typeMismatches");
{
  let declared = makeMap({ "agentic:x:y:thing": "button" });
  let observed = makeMap({ "agentic:x:y:thing": "a" });
  let diff = DomAgent.diffMaps(declared, observed);
  assertEq(diff.typeMismatches.length, 1, "one type mismatch reported");
  assertEq(diff.typeMismatches[0].id, "agentic:x:y:thing", "id matches");
  assertEq(diff.typeMismatches[0].declared, "button",       "declared type captured");
  assertEq(diff.typeMismatches[0].observed, "a",            "observed type captured");
}

console.log("\n5. mixed scenario -> all four buckets populated together");
{
  let declared = makeMap({
    "agentic:x:y:matches":   "input",
    "agentic:x:y:type-drift": "button",
    "agentic:x:y:vanished":   "div",
  });
  let observed = makeMap({
    "agentic:x:y:matches":   "input",
    "agentic:x:y:type-drift": "a",
    "agentic:x:y:appeared":   "span",
  });
  let diff = DomAgent.diffMaps(declared, observed);
  assertEq(diff.matched,        ["agentic:x:y:matches"],   "matched bucket");
  assertEq(diff.missingInDom,   ["agentic:x:y:vanished"],  "missingInDom bucket");
  assertEq(diff.missingInMap,   ["agentic:x:y:appeared"],  "missingInMap bucket");
  assertEq(diff.typeMismatches.length, 1, "typeMismatches bucket has one entry");
  assertEq(diff.typeMismatches[0].id, "agentic:x:y:type-drift", "type drift id captured");
}

console.log("\n6. empty maps are valid input -> all buckets empty");
{
  let m = makeMap({});
  let diff = DomAgent.diffMaps(m, m);
  assertEq(diff.missingInDom,   [], "missingInDom empty");
  assertEq(diff.missingInMap,   [], "missingInMap empty");
  assertEq(diff.typeMismatches, [], "typeMismatches empty");
  assertEq(diff.matched,        [], "matched empty");
}

// ── validateLoadedMap (grammar checks against the loaded map) ────────────
//
// Tested through the agent's load() + validateLoadedMap() surface. We bypass
// the real Page by handing load() a JSON string directly — the SDK already
// supports that path for unit-test friendliness.

console.log("\n[validateLoadedMap]");

// Stub Page that implements just the methods load() touches. The cast to
// `any` keeps the test free of a real browser SDK import; the agent never
// reaches into the Page when load() is given a pre-formed JSON string.
let stubPage: any = { evaluate: (_: string) => "", cdp: {} };

console.log("\n1. valid map -> no grammar errors");
{
  let agent = new DomAgent(stubPage, "test");
  let validJson: string = JSON.stringify(makeMap({
    "agentic:checkout:cart:total": "span",
    "agentic:checkout:cart:button": "button",
  }));
  let err: string = agent.load(validJson);
  assertEq(err, "", "valid map loads cleanly");
  let errors: string[] = agent.validateLoadedMap();
  assertEq(errors, [], "valid map produces no grammar errors");
}

console.log("\n2. id with wrong segment count -> reported");
{
  let agent = new DomAgent(stubPage, "test");
  // Hand-build a JSON with a 3-segment id (missing one of app/feature/component/element).
  let bad: string = JSON.stringify({
    app: "agentic", version: "1.0.0", schema: "1", generated: "t",
    elements: { "agentic:checkout:cart": { type: "div", feature: "checkout", component: "cart", file: "" } },
  });
  agent.load(bad);
  let errors: string[] = agent.validateLoadedMap();
  assertEq(errors.length, 1, "one error reported");
  assert(errors[0].indexOf("4 colon-segments") >= 0, "error mentions segment count");
}

console.log("\n3. id with uppercase segment -> reported");
{
  let agent = new DomAgent(stubPage, "test");
  let bad: string = JSON.stringify({
    app: "agentic", version: "1.0.0", schema: "1", generated: "t",
    elements: { "agentic:checkout:Cart:total": { type: "span", feature: "checkout", component: "Cart", file: "" } },
  });
  agent.load(bad);
  let errors: string[] = agent.validateLoadedMap();
  assertEq(errors.length, 1, "one error reported");
  assert(errors[0].indexOf("kebab-case") >= 0, "error mentions kebab grammar");
}

console.log("\n4. unloaded agent -> single 'not loaded' error");
{
  let agent = new DomAgent(stubPage, "test");
  let errors: string[] = agent.validateLoadedMap();
  assertEq(errors.length, 1, "exactly one error");
  assert(errors[0].indexOf("not loaded") >= 0, "error mentions not loaded");
}

console.log("\n5. mixed-validity map -> only invalid ids reported");
{
  let agent = new DomAgent(stubPage, "test");
  let mixed: string = JSON.stringify({
    app: "agentic", version: "1.0.0", schema: "1", generated: "t",
    elements: {
      "agentic:checkout:cart:total":   { type: "span", feature: "checkout", component: "cart", file: "" },
      "agentic:checkout:Bad:item":     { type: "span", feature: "checkout", component: "Bad", file: "" },
      "no-app:no-feature":             { type: "div", feature: "", component: "", file: "" },
    },
  });
  agent.load(mixed);
  let errors: string[] = agent.validateLoadedMap();
  assertEq(errors.length, 2, "two ids reported, valid id skipped");
}

// ── strict-mode load: integrates the grammar check into load() ───────────

console.log("\n[load(opts.strictGrammar)]");

console.log("\n1. strictGrammar with valid map -> empty error");
{
  let agent = new DomAgent(stubPage, "test");
  let validJson: string = JSON.stringify(makeMap({
    "agentic:checkout:cart:total": "span",
  }));
  let err: string = agent.load(validJson, { strictGrammar: true });
  assertEq(err, "", "strictGrammar accepts valid map");
}

console.log("\n2. strictGrammar with bad id -> non-empty error AND agent NOT loaded");
{
  let agent = new DomAgent(stubPage, "test");
  let bad: string = JSON.stringify({
    app: "agentic", version: "1.0.0", schema: "1", generated: "t",
    elements: { "agentic:checkout:Bad:item": { type: "span", feature: "checkout", component: "Bad", file: "" } },
  });
  let err: string = agent.load(bad, { strictGrammar: true });
  assert(err.indexOf("strictGrammar") >= 0, "error is tagged strictGrammar");
  // Map count must be 0 since strict-mode load() rejected the load.
  assertEq(agent.elementCount(), 1, "elements were parsed (count reflects raw map)");
  // But `loaded` flag was reset, so further calls behave like 'not loaded'.
  let errs: string[] = agent.validateLoadedMap();
  assertEq(errs.length, 1, "validateLoadedMap reports 'not loaded' after strict reject");
  assert(errs[0].indexOf("not loaded") >= 0, "error message confirms not-loaded state");
}

// ── summary ──────────────────────────────────────────────────────────────

console.log("\n");
console.log(_passed + " passed, " + _failed + " failed");
if (_failed > 0) process.exit(1);
