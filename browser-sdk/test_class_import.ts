// Gap A/B: exported classes from imported modules must compile with correct
// ClassName_method naming and implicit `this` parameter.
//
// Gap C: .length on non-Identifier string expressions must call
// just_string_length, not just_array_length.
//
// Run: jsc test devtools/main/features/browser/browser-sdk/test_class_import.ts --native

import { StringUtil, Counter } from "./test_class_module";

let passed: number = 0;
let failed: number = 0;
function ok(condition: boolean, msg: string): void {
  if (condition) { passed = passed + 1; console.log("  PASS: " + msg); }
  else { failed = failed + 1; console.log("  FAIL: " + msg); }
}

// ---------------------------------------------------------------------------
// Gap A/B: imported class instance methods and static methods
// ---------------------------------------------------------------------------
console.log("1. Imported class — instance methods");
const util: StringUtil = new StringUtil("Hello, ");
ok(util.prepend("world") === "Hello, world", "instance method: prepend");

console.log("2. Imported class — static method");
ok(StringUtil.wrap("test") === "[test]", "static method: wrap");

console.log("3. Imported class — constructor + mutating method");
const counter: Counter = new Counter(0);
ok(counter.increment() === 1, "increment returns 1");
ok(counter.increment() === 2, "increment returns 2");
ok(counter.get() === 2, "get returns 2");

// ---------------------------------------------------------------------------
// Gap C: .length on non-Identifier string expressions
// ---------------------------------------------------------------------------
console.log("4. .length on string method results");
const s: string = "hello world";
ok(s.toUpperCase().length === 11, "toUpperCase().length == 11");
ok(s.substring(6).length === 5, "substring().length == 5");
ok(s.trim().length === 11, "trim().length == 11");

console.log("5. .length on string concatenation result");
const a: string = "foo";
const b: string = "bar";
ok((a + b).length === 6, "(a+b).length == 6");

console.log("6. .length on string literal");
ok("hello".length === 5, "'hello'.length == 5");

// ---------------------------------------------------------------------------
console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) { process.exit(1); }
