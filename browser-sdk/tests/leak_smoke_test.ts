// Runtime test for the cleanup hooks added to guard `launchBrowser` /
// `Browser.launch` against leaked subprocesses.
//
// The real `launchBrowser` uses `jst_ws_*` FFI which only exists under the
// JustScript (jsc) runtime — so we can't spawn a real Chrome from Bun/Node.
// Instead we test the cleanup-hook machinery directly:
//   1. Spawn a long-running dummy subprocess via `child_process.spawn`
//   2. Wrap it as a fake Browser and push into `activeBrowsers` via
//      `__internalCleanupHooks.trackBrowserForCleanup`
//   3. Trigger each exit path (uncaught throw, SIGINT, process.exit,
//      unhandled rejection) from a child Node process
//   4. Parent asserts the dummy subprocess got killed in every path
//
// Parent/child split: the parent driver counts orphan dummies before and
// after each child run; the child spawns the dummy, registers it for
// cleanup, then takes the chosen exit path.
//
// Run:  bun tests/leak_smoke_test.ts

import { spawn, spawnSync, ChildProcess } from "child_process";
import { __internalCleanupHooks } from "../browser";

// ── child-mode: spawn a dummy subprocess, register for cleanup, exit ─────

let scenarioArg: string = "";
let markerFile: string = "";
for (let i = 0; i < process.argv.length; i = i + 1) {
  let a = process.argv[i];
  if (a.indexOf("--scenario=") === 0) scenarioArg = a.substring("--scenario=".length);
  if (a.indexOf("--marker=") === 0) markerFile = a.substring("--marker=".length);
}

function runChildScenario(name: string, marker: string): void {
  // Dummy subprocess that runs until killed. Using Node itself keeps the
  // test cross-platform (no dependency on sleep/powershell/etc).
  let dummy: ChildProcess = spawn(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000)"],
    { stdio: "ignore", detached: false },
  );
  if (dummy.pid === undefined) {
    console.error("child: failed to spawn dummy");
    process.exit(3);
  }
  // Leave a breadcrumb so the parent can find this PID after the child dies.
  require("fs").writeFileSync(marker, String(dummy.pid));
  console.log("child[" + name + "]: spawned dummy PID=" + dummy.pid);

  // Fake Browser with only the fields the cleanup path touches.
  let fakeBrowser: any = { process: dummy };
  __internalCleanupHooks.trackBrowserForCleanup(fakeBrowser);

  if (name === "uncaught-throw") {
    throw new Error("intentional throw — uncaughtException hook should fire");
  }
  if (name === "process-exit") {
    process.exit(0);
  }
  if (name === "sigint") {
    setTimeout(() => process.kill(process.pid, "SIGINT"), 100);
    setTimeout(() => { /* keep event loop alive */ }, 5000);
    return;
  }
  if (name === "unhandled-rejection") {
    Promise.reject(new Error("intentional rejection — unhandledRejection hook should fire"));
    setTimeout(() => { /* hold */ }, 500);
    return;
  }
  console.error("child: unknown scenario " + name);
  process.exit(2);
}

if (scenarioArg !== "") {
  runChildScenario(scenarioArg, markerFile);
  // Execution returns here only for sigint / unhandled-rejection, which
  // are handled by the installed signal/rejection listeners. Keep the
  // event loop alive so those handlers get to run.
}

// ── parent-mode: run each scenario, verify dummy was killed ─────────────

function scenarios(): string[] {
  return ["uncaught-throw", "process-exit", "sigint", "unhandled-rejection"];
}

function pidIsAlive(pid: number): boolean {
  // `process.kill(pid, 0)` throws if the process is dead, returns true if
  // alive. Cross-platform and no external tools required.
  try {
    process.kill(pid, 0);
    return true;
  } catch (_e) {
    return false;
  }
}

interface ScenarioResult { name: string; dummyPid: number; killed: boolean; exit: number | null; }

function runOne(name: string): ScenarioResult {
  let marker: string = require("path").join(
    require("os").tmpdir(),
    "jw_leak_" + name + "_" + process.pid + "_" + Date.now() + ".pid",
  );
  let r = spawnSync(
    process.execPath,
    [process.argv[1], "--scenario=" + name, "--marker=" + marker],
    { stdio: "inherit", env: process.env },
  );
  // Give Node a moment to reap the killed child subprocess.
  let waitUntil = Date.now() + 2000;
  while (Date.now() < waitUntil) { /* spin */ }

  let pidStr = "";
  try { pidStr = require("fs").readFileSync(marker, "utf8"); } catch (_e) { /* missing */ }
  let dummyPid: number = parseInt(pidStr, 10);
  let killed: boolean = isNaN(dummyPid) ? false : !pidIsAlive(dummyPid);
  // Always try to clean up the dummy if it's somehow still alive — the
  // test should never leak even on failure.
  if (!killed && !isNaN(dummyPid)) {
    try { process.kill(dummyPid, "SIGKILL"); } catch (_e) { /* ignore */ }
  }
  try { require("fs").unlinkSync(marker); } catch (_e) { /* ignore */ }
  return { name: name, dummyPid: dummyPid, killed: killed, exit: r.status };
}

if (scenarioArg === "") {
  console.log("\n=== cleanup-hook leak test ===");
  console.log("Each scenario spawns a dummy subprocess, registers it for cleanup,");
  console.log("then exits via the named path. The cleanup hooks must kill the");
  console.log("dummy on every exit path — otherwise we have a leak.\n");

  let failures: string[] = [];
  let names = scenarios();
  for (let i = 0; i < names.length; i = i + 1) {
    console.log("\n--- " + names[i] + " ---");
    let r = runOne(names[i]);
    let status = r.killed ? "KILLED" : "LEAKED";
    console.log("PARENT: dummyPid=" + r.dummyPid + " status=" + status + " childExit=" + r.exit);
    if (!r.killed) failures.push(names[i]);
  }

  console.log("\n=== summary ===");
  if (failures.length === 0) {
    console.log("PASS: all cleanup paths killed their registered subprocess");
    process.exit(0);
  } else {
    console.error("FAIL: leaked on: " + failures.join(", "));
    process.exit(1);
  }
}
