// Tests for browser manager — Chrome discovery and launch config.

import { findChromeBinary, findBridgeScript, LaunchConfig, defaultLaunchConfig, getNextPort } from "./manager";
import { viewportDefault } from "./types";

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

// 1. findChromeBinary
console.log("1. findChromeBinary");
let chrome: string = findChromeBinary();
console.log("  Chrome path: " + (chrome || "(not found)"));
// Chrome should be found on this system (Windows with Chrome installed)
assert(chrome !== "", "chrome binary found");
assert(chrome.indexOf("chrome") >= 0 || chrome.indexOf("Chrome") >= 0, "path contains chrome");

// 2. findBridgeScript
console.log("2. findBridgeScript");
let bridge: string = findBridgeScript();
console.log("  Bridge path: " + (bridge || "(not found)"));
assert(bridge !== "", "bridge script found");
assert(bridge.indexOf("cdp_bridge_native.ts") >= 0, "path contains cdp_bridge_native.ts");

// 3. LaunchConfig defaults
console.log("3. LaunchConfig defaults");
let config: LaunchConfig = defaultLaunchConfig();
assert(config.headless === true, "default headless is true");
assert(config.timeout === 30000, "default timeout is 30000");
assert(config.slowMo === 0, "default slowMo is 0");
assert(config.browserType === "chrome", "default browser is chrome");
assert(config.executablePath === "", "default executablePath is empty");
assert(config.viewport.width === 1280, "default viewport width");
assert(config.viewport.height === 720, "default viewport height");

// 4. getNextPort increments
console.log("4. getNextPort");
let p1: number = getNextPort();
let p2: number = getNextPort();
assert(p2 === p1 + 1, "port increments, got: " + p1 + " -> " + p2);

// 5. LaunchConfig custom
console.log("5. LaunchConfig custom");
let custom: LaunchConfig = new LaunchConfig();
custom.headless = false;
custom.timeout = 60000;
custom.slowMo = 100;
custom.args.push("--incognito");
assert(custom.headless === false, "custom headless");
assert(custom.timeout === 60000, "custom timeout");
assert(custom.args.length === 1, "custom args length");
assert(custom.args[0] === "--incognito", "custom arg value");

console.log("\n" + passed + " passed, " + failed + " failed");
