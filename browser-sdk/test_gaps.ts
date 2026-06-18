// Tests for known compiler gaps:
// 1. .length on global-scope string referenced inside a function
// 2. direct return of method call (no intermediate variable)

let passed: number = 0;
let failed: number = 0;
function ok(condition: boolean, msg: string): void {
  if (condition) { passed = passed + 1; console.log("  PASS: " + msg); }
  else { failed = failed + 1; console.log("  FAIL: " + msg); }
}

// ---------------------------------------------------------------------------
// Gap 1: .length on global-scope string used inside a function body
// ---------------------------------------------------------------------------
const globalStr: string = "hello world";

function getLen(): number {
  return globalStr.length;
}

function getLenGt3(): boolean {
  return globalStr.length > 3;
}

console.log("1. .length on global string inside function");
ok(getLen() === 11, "global string length == 11, got: " + getLen());
ok(getLenGt3(), "global string length > 3");

// ---------------------------------------------------------------------------
// Gap 2: direct return of method call (no intermediate variable)
// ---------------------------------------------------------------------------
function directSubstr(): string {
  const s: string = "hello world";
  return s.substring(6);
}

function directToUpper(): string {
  const s: string = "hello";
  return s.toUpperCase();
}

function directIndexOf(): number {
  const s: string = "hello world";
  return s.indexOf("world");
}

console.log("2. direct return of method call");
ok(directSubstr() === "world", "direct return substring, got: " + directSubstr());
ok(directToUpper() === "HELLO", "direct return toUpperCase, got: " + directToUpper());
ok(directIndexOf() === 6, "direct return indexOf, got: " + directIndexOf());

// ---------------------------------------------------------------------------
console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) { process.exit(1); }
