// Tests for browser error types.

import {
  BrowserError, browserError, cdpError, timeoutError, elementNotFound,
  launchFailed, screenshotFailed, jsError,
  ERR_CDP, ERR_TIMEOUT, ERR_ELEMENT_NOT_FOUND, ERR_LAUNCH_FAILED,
  ERR_SCREENSHOT_FAILED, ERR_JAVASCRIPT,
} from "./error";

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

// 1. browserError factory
console.log("1. browserError factory");
let e1: BrowserError = browserError(ERR_LAUNCH_FAILED, "chrome not found");
assert(e1.kind === ERR_LAUNCH_FAILED, "kind is launch_failed");
assert(e1.message === "chrome not found", "message matches");
assert(e1.code === 0, "code is 0");

// 2. cdpError factory
console.log("2. cdpError factory");
let e2: BrowserError = cdpError(-32000, "target closed");
assert(e2.kind === ERR_CDP, "kind is cdp");
assert(e2.code === -32000, "code is -32000");
assert(e2.toString().indexOf("-32000") >= 0, "toString includes code");
assert(e2.toString().indexOf("target closed") >= 0, "toString includes message");

// 3. timeoutError factory
console.log("3. timeoutError factory");
let e3: BrowserError = timeoutError("waited 30s");
assert(e3.kind === ERR_TIMEOUT, "kind is timeout");
assert(e3.message === "waited 30s", "message matches");

// 4. elementNotFound factory
console.log("4. elementNotFound factory");
let e4: BrowserError = elementNotFound(".missing-class");
assert(e4.kind === ERR_ELEMENT_NOT_FOUND, "kind is element_not_found");
assert(e4.message === ".missing-class", "message is selector");

// 5. Other factories
console.log("5. Other factories");
let e5: BrowserError = launchFailed("permission denied");
assert(e5.kind === ERR_LAUNCH_FAILED, "launchFailed kind");

let e6: BrowserError = screenshotFailed("clip out of bounds");
assert(e6.kind === ERR_SCREENSHOT_FAILED, "screenshotFailed kind");

let e7: BrowserError = jsError("ReferenceError: x is not defined");
assert(e7.kind === ERR_JAVASCRIPT, "jsError kind");
assert(e7.message === "ReferenceError: x is not defined", "jsError message");

// 6. toString for non-CDP errors
console.log("6. toString format");
let e8: BrowserError = timeoutError("selector not found");
assert(e8.toString() === "timeout: selector not found", "toString format");

console.log("\n" + passed + " passed, " + failed + " failed");
