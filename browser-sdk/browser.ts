// Browser — top-level browser automation API. Ported from Rust browser.rs.

import { spawnSync } from "child_process";
import { CdpClient } from "./cdp_client";
import { Page } from "./page";
import {
  LaunchConfig, BrowserProcess, defaultLaunchConfig,
  launchBrowserProcess, waitForDebugger,
  getWsUrl, findPersistentBridgeScript, findRelayScript,
} from "./manager";
import { findAvailablePort } from "./server";
import { Viewport, viewportDefault } from "./types";

// ---------------------------------------------------------------------------
// Process cleanup — kill all tracked browsers on every exit path to prevent
// orphaned Chrome instances. Covers:
//   - clean Node exit (`process.exit()`, end of event loop)
//   - SIGINT (Ctrl+C), SIGTERM (graceful shutdown), SIGHUP (terminal closed)
//   - uncaught exceptions and unhandled promise rejections
//
// Without these, a thrown assertion in a generated `_browser_test.gen.ts`
// would leak its Chrome subprocess every run; running the suite N times
// leaves N browsers in task manager.
// ---------------------------------------------------------------------------

let activeBrowsers: Browser[] = [];
let cleanupHandlersRegistered: boolean = false;

/**
 * Kill every browser that is still tracked. Iterates a snapshot so the list
 * can be safely mutated by concurrent `Browser.close()` calls, and clears
 * the underlying list at the end so a follow-up handler (e.g., SIGTERM
 * arriving after `process.on("exit")` already ran) is a no-op.
 */
function killAllActiveBrowsers(): void {
  let snapshot: Browser[] = activeBrowsers.slice();
  let i: number = 0;
  while (i < snapshot.length) {
    try { snapshot[i].process.kill(); } catch (_e) { /* best-effort */ }
    i = i + 1;
  }
  activeBrowsers.length = 0;
}

/**
 * Register all exit/signal/exception handlers exactly once per process.
 * Idempotent so every `launchBrowser`/`Browser.launch` call can invoke it
 * unconditionally without piling up duplicate listeners.
 */
function registerCleanupHandlers(): void {
  if (cleanupHandlersRegistered) return;
  cleanupHandlersRegistered = true;

  // Clean exit — runs synchronously before Node returns control to the OS.
  process.on("exit", () => { killAllActiveBrowsers(); });

  // Signals — terminate Chrome first, then re-exit with the conventional
  // 128 + signal-number code so calling shells/CI see the real cause.
  // (Node's default behaviour without a SIGINT handler is exit 130, but
  // installing any handler suppresses that, so we set the code explicitly.)
  let signalExitCodes: { name: string; code: number }[] = [
    { name: "SIGINT",  code: 130 },
    { name: "SIGTERM", code: 143 },
    { name: "SIGHUP",  code: 129 },
  ];
  let s: number = 0;
  while (s < signalExitCodes.length) {
    let entry = signalExitCodes[s];
    process.on(entry.name as "SIGINT" | "SIGTERM" | "SIGHUP", () => {
      killAllActiveBrowsers();
      process.exit(entry.code);
    });
    s = s + 1;
  }

  // Uncaught errors — surface them, kill browsers, exit non-zero. Without
  // this the default behaviour also kills Node, which would then trigger
  // the "exit" handler; doing it explicitly logs the cause so the orphan
  // diagnostic isn't lost in stderr.
  process.on("uncaughtException", (err: Error) => {
    killAllActiveBrowsers();
    console.error("uncaughtException:", err);
    process.exit(1);
  });
  process.on("unhandledRejection", (reason: unknown) => {
    killAllActiveBrowsers();
    console.error("unhandledRejection:", reason);
    process.exit(1);
  });
}

/**
 * Register a freshly launched browser for cleanup tracking. Centralises the
 * two-line invocation that both `Browser.launch` and the free `launchBrowser`
 * function need, so the next leak-prone factory function can't forget to
 * wire it up.
 */
function trackBrowserForCleanup(browser: Browser): void {
  registerCleanupHandlers();
  activeBrowsers.push(browser);
}

/**
 * Test-only hooks that let leak tests exercise the cleanup machinery
 * without a real Chrome subprocess. A test can push a mock
 * `{ process: { kill() {...} } }` onto `activeBrowsers`, trigger each
 * exit path (throw, signal, process.exit), and verify the mock's kill()
 * was invoked. These names are prefixed with `__` so they read as "do not
 * depend on outside this repository's own test suite".
 *
 * Public Browser API is unchanged — the only new export is this namespace.
 */
export const __internalCleanupHooks = {
  activeBrowsers: activeBrowsers,
  registerCleanupHandlers,
  trackBrowserForCleanup,
  killAllActiveBrowsers,
};

// ---------------------------------------------------------------------------
// Browser class
// ---------------------------------------------------------------------------

export class Browser {
  cdp: CdpClient;
  process: BrowserProcess;
  config: LaunchConfig;
  pages: Page[];

  constructor(cdp: CdpClient, browserProcess: BrowserProcess, config: LaunchConfig) {
    this.cdp = cdp;
    this.process = browserProcess;
    this.config = config;
    this.pages = [];
  }

  // -----------------------------------------------------------------------
  // Launch
  // -----------------------------------------------------------------------

  static launch(config: LaunchConfig): Browser {
    let bp: BrowserProcess = launchBrowserProcess(config);
    // From here on, any throw must kill `bp` before re-raising — otherwise
    // the spawned Chrome lives on as an orphan (the cleanup hooks do not
    // track it until trackBrowserForCleanup runs). A broken CDP connection
    // is the most common way this path throws in practice.
    try {
      let wsUrl: string = waitForDebugger(bp.port, config.timeout);
      if (wsUrl === "") {
        throw new Error("Chrome debugger did not respond within " + config.timeout + "ms on port " + bp.port);
      }
      let cdp: CdpClient = CdpClient.connectDirect(wsUrl, "", config.timeout);
      let browser: Browser = new Browser(cdp, bp, config);
      trackBrowserForCleanup(browser);
      return browser;
    } catch (e: unknown) {
      try { bp.kill(); } catch (_e) { /* best-effort */ }
      throw e;
    }
  }

  static launchDefault(): Browser {
    return Browser.launch(defaultLaunchConfig());
  }

  // -----------------------------------------------------------------------
  // Page management
  // -----------------------------------------------------------------------

  newPage(): Page {
    // The bridge creates a new WebSocket connection per command, so sessions
    // don't persist. Instead, use the page's direct WebSocket URL (sessionless).
    // The initial Chrome launch already has a page at about:blank — reuse it
    // for the first page, or create a new target for subsequent pages.
    let pageCdp: CdpClient;
    let targetId: string = "";

    if (this.pages.length === 0) {
      // Reuse the initial page (already connected)
      pageCdp = this.cdp;
      targetId = "initial";
    } else if (this.cdp.isNative()) {
      // Native: create a new target and attach via session on the existing WS connection.
      // Sessions are multiplexed — no new port or bridge process needed.
      let newTargetId: string = this.cdp.targetCreateTarget("about:blank");
      if (newTargetId === "") {
        throw new Error("Failed to create new target");
      }
      let sessionId: string = this.cdp.targetAttachToTarget(newTargetId);
      if (sessionId === "") {
        throw new Error("Failed to attach to new target (targetId=" + newTargetId + ")");
      }
      pageCdp = this.cdp.withSession(sessionId);
      targetId = newTargetId;
    } else {
      // Fallback: open a new tab, find its WS URL, create a new connection.
      this.cdp.evaluate("window.open('about:blank')");
      this.sleepMs(500);
      let newWs: string = this.findNewPageWsUrl();
      if (newWs === "") {
        throw new Error("Failed to get WS URL for new page");
      }
      let pageStart: number = 19200 + Math.floor(Math.random() * 800);
      let pagePort: number = findAvailablePort(pageStart, 200);
      if (pagePort <= 0) {
        throw new Error("No available port found for new page bridge (searched " + pageStart + "-" + (pageStart + 199) + ").");
      }
      pageCdp = CdpClient.createPersistent(
        newWs, this.cdp.bridgeScript, this.cdp.relayScript, "", pagePort
      );
      targetId = "page-" + this.pages.length;
    }

    let vp: Viewport = this.config.viewport;
    let page: Page = new Page(pageCdp, targetId, "", vp, this.config.timeout, this.config.slowMo);
    this.pages.push(page);
    return page;
  }

  private findNewPageWsUrl(): string {
    let url: string = "http://localhost:" + this.process.port + "/json";
    try {
      let result = spawnSync("curl", ["-s", "--max-time", "2", url], {
        encoding: "utf-8",
        timeout: 5000,
      });
      if (result.status !== 0) return "";
      let targets = JSON.parse(result.stdout);
      // Return the last page target (newest)
      let i: number = targets.length - 1;
      while (i >= 0) {
        if (targets[i].type === "page" && targets[i].webSocketDebuggerUrl) {
          return targets[i].webSocketDebuggerUrl;
        }
        i = i - 1;
      }
    } catch (_e) { /* ignore */ }
    return "";
  }

  private sleepMs(ms: number): void {
    try {
      spawnSync("sleep", [String(ms / 1000)], { timeout: ms + 1000, stdio: "ignore" });
    } catch (_e) {
      try {
        spawnSync("ping", ["-n", "1", "127.0.0.1"], { timeout: ms + 1000, stdio: "ignore" });
      } catch (_e2) { /* ignore */ }
    }
  }

  // -----------------------------------------------------------------------
  // Info
  // -----------------------------------------------------------------------

  version(): string {
    let result: string = this.cdp.sendJson("Browser.getVersion", "");
    if (result === "") return "";
    return this.cdp.extractStringField(result, "product");
  }

  userAgent(): string {
    let result: string = this.cdp.sendJson("Browser.getVersion", "");
    if (result === "") return "";
    return this.cdp.extractStringField(result, "userAgent");
  }

  // -----------------------------------------------------------------------
  // Context management
  // -----------------------------------------------------------------------

  newContext(): BrowserContext {
    let result: string = this.cdp.sendJson("Target.createBrowserContext", "");
    let contextId: string = "";
    if (result !== "") {
      contextId = this.cdp.extractStringField(result, "browserContextId");
    }
    return new BrowserContext(this, contextId);
  }

  disposeContext(contextId: string): void {
    this.cdp.sendJson("Target.disposeBrowserContext", '{"browserContextId":"' + contextId + '"}');
  }

  // -----------------------------------------------------------------------
  // Close
  // -----------------------------------------------------------------------

  close(): void {
    let i: number = 0;
    while (i < this.pages.length) {
      this.pages[i].close();
      i = i + 1;
    }
    this.pages = [];
    this.cdp.closeBridge();
    this.process.kill();

    // Remove from active list so exit handler doesn't double-kill
    let idx: number = activeBrowsers.indexOf(this);
    if (idx >= 0) {
      activeBrowsers.splice(idx, 1);
    }
  }
}

// ---------------------------------------------------------------------------
// BrowserContext
// ---------------------------------------------------------------------------

export class BrowserContext {
  browser: Browser;
  contextId: string;

  constructor(browser: Browser, contextId: string) {
    this.browser = browser;
    this.contextId = contextId;
  }

  newPage(): Page {
    // Delegate to browser's newPage — context isolation is limited
    // with the bridge approach since sessions don't persist
    return this.browser.newPage();
  }

  cookies(): string {
    return this.browser.cdp.networkGetCookies([]);
  }

  clearCookies(): void {
    this.browser.cdp.networkClearBrowserCookies();
  }

  close(): void {
    if (this.contextId !== "") {
      this.browser.disposeContext(this.contextId);
    }
  }
}

// Standalone launch function — jsc does not emit static methods
export function launchBrowser(config: LaunchConfig): Browser {
  let bp: BrowserProcess = launchBrowserProcess(config);
  // Protect the spawn→register window: any throw between here and
  // trackBrowserForCleanup would orphan `bp`, because the cleanup hooks
  // only kill subprocesses that are in `activeBrowsers`. `CdpClient.connectDirect`
  // can throw (bad runtime, missing FFI, bridge script not found, wire
  // protocol error), and the previous version had no guard — every such
  // throw leaked one Chrome per attempt.
  try {
    let wsUrl: string = waitForDebugger(bp.port, config.timeout);
    if (wsUrl === "") {
      throw new Error("Chrome debugger did not respond within " + config.timeout + "ms on port " + bp.port);
    }
    let cdp: CdpClient = CdpClient.connectDirect(wsUrl, "", config.timeout);
    let browser: Browser = new Browser(cdp, bp, config);
    trackBrowserForCleanup(browser);
    return browser;
  } catch (e: unknown) {
    try { bp.kill(); } catch (_e) { /* best-effort */ }
    throw e;
  }
}
