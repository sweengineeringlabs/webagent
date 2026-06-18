// Fixture-driven runtime tests for `DomAgent`.
//
// Loads the actual `dom-address-map.json` files emitted by `justw generate
// app` for the example projects and runs them through the runtime SDK.
// Closes the producer↔consumer contract loop: a regression in either layer
// (the cli's `build_dom_address_map` or the SDK's parser) surfaces here.
//
// Run:  bun tests/agent_fixture_test.ts

import { readFileSync } from "fs";
import { resolve } from "path";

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

// Resolve relative to this file rather than the cwd so the test runs the
// same way under `bun tests/...` and `node --import tsx tests/...`.
let HERE: string = resolve(import.meta.dirname || ".");
let REPO: string = resolve(HERE, "../../../../..");

let BY_FEATURE_MAP: string = resolve(
  REPO, "examples/by-feature-app/public/dom-address-map.json"
);
let FROM_OPENAPI_MAP: string = resolve(
  REPO, "examples/from-openapi-app/public/dom-address-map.json"
);

const FIXTURES: { name: string, path: string }[] = [
  { name: "by-feature-app",  path: BY_FEATURE_MAP },
  { name: "from-openapi-app", path: FROM_OPENAPI_MAP },
];

interface StubPage { evaluate(_js: string): string; cdp: any; }
let stubPage: StubPage = { evaluate: (_: string) => "", cdp: {} };

// ── 1. Every fixture map is loadable and grammar-clean ──────────────────

console.log("\n[fixture maps load and pass V1/V2 grammar]");

for (let i = 0; i < FIXTURES.length; i = i + 1) {
  let fixture = FIXTURES[i];
  console.log("\n" + (i + 1) + ". " + fixture.name);
  let body: string = readFileSync(fixture.path, "utf8");
  assert(body.length > 0, "fixture file '" + fixture.name + "' is non-empty");

  let agent = new DomAgent(stubPage as any, "fixture-test");
  let err: string = agent.load(body);
  assertEq(err, "", "load() accepts the producer-emitted map");
  assert(agent.elementCount() > 0, "map has at least one element");

  // The producer validates IDs against the same V1/V2 grammar at codegen
  // time, so this *must* return zero errors. A failure here means the
  // producer wrote a map the runtime would reject — the layers disagree.
  let grammarErrs: string[] = agent.validateLoadedMap();
  assertEq(grammarErrs, [], "producer-emitted ids pass runtime V1/V2 grammar");
}

// ── 2. Strict-mode load accepts the same fixtures ───────────────────────

console.log("\n[strictGrammar accepts every fixture]");

for (let i = 0; i < FIXTURES.length; i = i + 1) {
  let fixture = FIXTURES[i];
  let body: string = readFileSync(fixture.path, "utf8");
  console.log("\n" + (i + 1) + ". " + fixture.name);

  let agent = new DomAgent(stubPage as any, "fixture-test");
  let err: string = agent.load(body, { strictGrammar: true });
  assertEq(err, "", "strictGrammar accepts producer-emitted map");
}

// ── 3. Descriptor shape matches the runtime contract ────────────────────

console.log("\n[fixture descriptors carry the runtime-required fields]");

{
  console.log("\n1. every entry has a `type` field that the runtime would accept");
  let body: string = readFileSync(BY_FEATURE_MAP, "utf8");
  let agent = new DomAgent(stubPage as any, "fixture-test");
  agent.load(body);
  let m: DomAddressMap = agent.getMap();
  let ids: string[] = Object.keys(m.elements);
  let untypedCount: number = 0;
  for (let i = 0; i < ids.length; i = i + 1) {
    let d = m.elements[ids[i]];
    if (d.type === undefined || d.type === "") untypedCount = untypedCount + 1;
  }
  assertEq(untypedCount, 0, "no entry is missing the `type` descriptor field");
}

{
  console.log("\n2. every entry id matches its descriptor's component segment");
  // Cross-layer invariant: the map's keys (`{{app}}:{{feature}}:{{component}}:{{element}}`)
  // and the descriptor's `component` field both come from the same component.
  // If the producer drifts on either side, an agent that derives one from the
  // other gets inconsistent answers.
  let body: string = readFileSync(BY_FEATURE_MAP, "utf8");
  let agent = new DomAgent(stubPage as any, "fixture-test");
  agent.load(body);
  let m: DomAddressMap = agent.getMap();
  let ids: string[] = Object.keys(m.elements);
  let mismatchCount: number = 0;
  for (let i = 0; i < ids.length; i = i + 1) {
    let id: string = ids[i];
    let parts: string[] = id.split(":");
    let descComponent: string = (m.elements[id] as any).component;
    if (parts.length === 4 && descComponent !== undefined && parts[2] !== descComponent) {
      mismatchCount = mismatchCount + 1;
    }
  }
  assertEq(mismatchCount, 0, "id segment[2] always equals descriptor.component");
}

// ── 4. The `app` field of the loaded map matches the V4 check input ─────

console.log("\n[the map's `app` field segments correctly]");

{
  let body: string = readFileSync(BY_FEATURE_MAP, "utf8");
  let agent = new DomAgent(stubPage as any, "fixture-test");
  agent.load(body);
  let m: DomAddressMap = agent.getMap();
  assert(m.app !== "", "map.app must be set (V4 check needs it)");

  // Every id in the map must have its first segment equal to map.app —
  // otherwise V4 would reject the agent's own producer-emitted ids.
  let ids: string[] = Object.keys(m.elements);
  let v4Mismatches: number = 0;
  for (let i = 0; i < ids.length; i = i + 1) {
    let firstSeg: string = ids[i].split(":")[0];
    if (firstSeg !== m.app) v4Mismatches = v4Mismatches + 1;
  }
  assertEq(v4Mismatches, 0, "every id's app segment matches map.app");
}

console.log("\n");
console.log(_passed + " passed, " + _failed + " failed");
if (_failed > 0) process.exit(1);
