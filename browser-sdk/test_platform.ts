// Tests for platform detection.

import { Platform, currentPlatform, OS_WINDOWS, OS_MACOS, OS_LINUX, ARCH_X64, ARCH_ARM64 } from "./platform";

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

// 1. Current platform detection
console.log("1. Current platform");
let p: Platform = currentPlatform();
assert(p.os === OS_WINDOWS || p.os === OS_MACOS || p.os === OS_LINUX, "os is valid, got: " + p.os);
assert(p.arch === ARCH_X64 || p.arch === ARCH_ARM64, "arch is valid, got: " + p.arch);
console.log("  OS: " + p.os + ", Arch: " + p.arch);

// 2. Chrome executable names
console.log("2. Chrome executable names");
let win: Platform = new Platform(OS_WINDOWS, ARCH_X64);
assert(win.chromeExecutable() === "chrome.exe", "windows chrome exe");
assert(win.chromeHeadlessShellExecutable() === "chrome-headless-shell.exe", "windows headless shell exe");

let mac: Platform = new Platform(OS_MACOS, ARCH_ARM64);
assert(mac.chromeExecutable() === "Google Chrome", "macos chrome exe");

let linux: Platform = new Platform(OS_LINUX, ARCH_X64);
assert(linux.chromeExecutable() === "chrome", "linux chrome exe");
assert(linux.chromeHeadlessShellExecutable() === "chrome-headless-shell", "linux headless shell");

// 3. Platform constructor
console.log("3. Platform constructor");
let custom: Platform = new Platform(OS_LINUX, ARCH_ARM64);
assert(custom.os === OS_LINUX, "custom os");
assert(custom.arch === ARCH_ARM64, "custom arch");

console.log("\n" + passed + " passed, " + failed + " failed");
