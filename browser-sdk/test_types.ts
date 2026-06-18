// Tests for browser types — validates type constructors and factory functions.

import {
  Viewport, viewportDefault, viewportNew, viewportMobile,
  viewportIphone14Pro, viewportDesktopHd, viewportIpad,
  Modifiers, MOD_ALT, MOD_CTRL, MOD_META, MOD_SHIFT,
  CdpRequest, CdpResponse, CdpEvent,
  BoundingBox, Cookie, CookieParam,
  CompareResult, COMPARE_MATCH, COMPARE_MISMATCH, COMPARE_NEW_BASELINE,
  NetworkConditions, networkNoThrottle, networkOffline, networkSlow3g,
  HeaderEntry, RequestPattern, requestPatternAll,
  StorageEntry, TouchPoint,
} from "./types";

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

// 1. Viewport defaults
console.log("1. Viewport defaults");
let vd: Viewport = viewportDefault();
assert(vd.width === 1280, "default width is 1280");
assert(vd.height === 720, "default height is 720");
assert(vd.deviceScaleFactor === 1.0, "default scale is 1.0");
assert(vd.isMobile === false, "default isMobile is false");
assert(vd.hasTouch === false, "default hasTouch is false");

// 2. Viewport factories
console.log("2. Viewport factories");
let vm: Viewport = viewportMobile(393, 852);
assert(vm.isMobile === true, "mobile isMobile is true");
assert(vm.hasTouch === true, "mobile hasTouch is true");
assert(vm.deviceScaleFactor === 2.0, "mobile scale is 2.0");

let vhd: Viewport = viewportDesktopHd();
assert(vhd.width === 1920, "desktopHd width");
assert(vhd.height === 1080, "desktopHd height");

let vipad: Viewport = viewportIpad();
assert(vipad.width === 768, "iPad width");
assert(vipad.height === 1024, "iPad height");

let vip: Viewport = viewportIphone14Pro();
assert(vip.width === 393, "iPhone14Pro width");
assert(vip.height === 852, "iPhone14Pro height");

// 3. Modifiers
console.log("3. Modifiers");
let m: Modifiers = new Modifiers();
assert(m.toFlags() === 0, "no mods = 0");
m.alt = true;
assert(m.toFlags() === MOD_ALT, "alt flag = 1");
m.ctrl = true;
assert(m.toFlags() === (MOD_ALT | MOD_CTRL), "alt+ctrl = 3");
m.shift = true;
assert(m.toFlags() === (MOD_ALT | MOD_CTRL | MOD_SHIFT), "alt+ctrl+shift = 11");
m.meta = true;
assert(m.toFlags() === (MOD_ALT | MOD_CTRL | MOD_META | MOD_SHIFT), "all mods = 15");

// 4. CDP types
console.log("4. CDP types");
let req: CdpRequest = new CdpRequest(1, "Page.navigate", { url: "http://test" }, "");
assert(req.id === 1, "request id");
assert(req.method === "Page.navigate", "request method");

let resp: CdpResponse = new CdpResponse(1, { frameId: "abc" }, null);
assert(resp.id === 1, "response id");
assert(resp.error === null, "response no error");

let evt: CdpEvent = new CdpEvent("Page.loadEventFired", { timestamp: 123 }, "sess1");
assert(evt.method === "Page.loadEventFired", "event method");
assert(evt.sessionId === "sess1", "event sessionId");

// 5. BoundingBox
console.log("5. BoundingBox");
let bb: BoundingBox = new BoundingBox(10, 20, 100, 50);
assert(bb.x === 10, "bbox x");
assert(bb.width === 100, "bbox width");

// 6. Cookie types
console.log("6. Cookie types");
let cp: CookieParam = new CookieParam("token", "abc123");
assert(cp.name === "token", "cookie name");
assert(cp.value === "abc123", "cookie value");
assert(cp.path === "/", "cookie default path");

// 7. CompareResult
console.log("7. CompareResult");
let crMatch: CompareResult = new CompareResult(COMPARE_MATCH, 0, new Uint8Array(0));
assert(crMatch.isMatch() === true, "match is match");
assert(crMatch.isNew() === false, "match is not new");

let crNew: CompareResult = new CompareResult(COMPARE_NEW_BASELINE, 0, new Uint8Array(0));
assert(crNew.isNew() === true, "new is new");
assert(crNew.isMatch() === false, "new is not match");

let crMismatch: CompareResult = new CompareResult(COMPARE_MISMATCH, 5.2, new Uint8Array(0));
assert(crMismatch.isMatch() === false, "mismatch is not match");
assert(crMismatch.diffPercentage === 5.2, "mismatch diff pct");

// 8. NetworkConditions
console.log("8. NetworkConditions");
let nc: NetworkConditions = networkNoThrottle();
assert(nc.offline === false, "no throttle not offline");
assert(nc.latency === 0, "no throttle zero latency");

let ncOff: NetworkConditions = networkOffline();
assert(ncOff.offline === true, "offline is offline");

let nc3g: NetworkConditions = networkSlow3g();
assert(nc3g.latency === 2000, "slow3g latency 2000");

// 9. Misc types
console.log("9. Misc types");
let he: HeaderEntry = new HeaderEntry("Content-Type", "text/html");
assert(he.name === "Content-Type", "header name");
assert(he.value === "text/html", "header value");

let rp: RequestPattern = requestPatternAll();
assert(rp.urlPattern === "*", "pattern all url");

let se: StorageEntry = new StorageEntry("key", "val");
assert(se.name === "key", "storage entry name");

let tp: TouchPoint = new TouchPoint(100, 200);
assert(tp.x === 100, "touch x");
assert(tp.y === 200, "touch y");
assert(tp.force === 1, "touch default force");

console.log("\n" + passed + " passed, " + failed + " failed");
