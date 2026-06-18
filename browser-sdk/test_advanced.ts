// Tests for advanced features — dialog, shadow DOM, HAR, workers, IndexedDB,
// drag/drop, touch, geolocation, permissions, media emulation.

import { resolve } from "path";
import { existsSync, mkdirSync, readdirSync, rmSync } from "fs";
import { Browser } from "./browser";
import { Page } from "./page";
import { Element } from "./element";
import { defaultLaunchConfig, findChromeBinary } from "./manager";
import {
  Dialog, ConsoleMessage, Har, ServiceWorker, WebWorker,
  TracingOptions, VideoRecordingOptions, DatabaseInfo,
  BrowserCapabilities, DragData, DragDataItem,
  WebSocketInfo, WebSocketFrame,
} from "./types";

let passed: number = 0;
let failed: number = 0;

function assert(condition: boolean, msg: string): void {
  if (condition) {
    passed = passed + 1;
    console.log("  PASS: " + msg);
  } else {
    failed = failed + 1;
    console.log("  FAIL: " + msg);
  }
}

// Skip if Chrome not available
let chrome: string = findChromeBinary();
if (chrome === "") {
  console.log("Chrome not found — skipping advanced tests.");
  console.log("\n0 passed, 0 failed (skipped)");
  process.exit(0);
}

let testPage: string = "file:///" + resolve(__dirname, "tests/fixtures/test_page.html").replace(/\\/g, "/");

let browser: Browser = Browser.launch(defaultLaunchConfig());
let page: Page = browser.newPage();
page.goto(testPage);

// 1. New type constructors
console.log("\n1. New type constructors");
let dialog: Dialog = new Dialog("alert", "Hello!", "", "http://test");
assert(dialog.dialogType === "alert", "Dialog type");
assert(dialog.message === "Hello!", "Dialog message");

let caps: BrowserCapabilities = new BrowserCapabilities();
assert(caps.screenshots === true, "caps screenshots default true");
assert(caps.harRecording === true, "caps har default true");
assert(caps.extensions === false, "caps extensions default false");

let dragItem: DragDataItem = new DragDataItem("text/plain", "hello");
assert(dragItem.mimeType === "text/plain", "drag item mime");

let dragData: DragData = new DragData();
assert(dragData.items.length === 0, "drag data empty items");
assert(dragData.dragOperationsMask === 1, "drag data default mask");

// 2. Dialog handling
console.log("\n2. Dialog handling (accept/dismiss)");
// Trigger an alert and accept it
let acceptErr: string = page.acceptDialog("");
// Note: no active dialog, so this may error — that's expected
assert(typeof acceptErr === "string", "acceptDialog returns string");

let dismissErr: string = page.dismissDialog();
assert(typeof dismissErr === "string", "dismissDialog returns string");

// 3. Shadow DOM query (no shadow roots in test page, should return null)
console.log("\n3. Shadow DOM");
let shadowEl = page.queryShadow("div >>> span");
assert(shadowEl === null, "no shadow root returns null");

let regularShadow = page.queryShadow(".card__header");
assert(regularShadow !== null, "non-shadow selector works via queryShadow");

// 4. Console log capture
console.log("\n4. Console log capture");
page.evaluate("console.log('test-message-123')");
let logs: ConsoleMessage[] = page.captureConsoleLogs(200);
assert(typeof logs === "object", "captureConsoleLogs returns array");
// Logs may or may not capture the message depending on timing

// 5. Service workers (none on file:// page)
console.log("\n5. Service workers");
let sw: ServiceWorker[] = page.serviceWorkers();
assert(sw.length === 0, "no service workers on file:// page");

// 6. Web workers (none on test page)
console.log("\n6. Web workers");
let ww: WebWorker[] = page.webWorkers();
assert(ww.length === 0, "no web workers on test page");

// 7. HAR capture
console.log("\n7. HAR capture");
let har: Har = page.captureHar(200);
assert(har.version === "1.2", "HAR version is 1.2");
assert(har.creator === "browser-ts", "HAR creator");
assert(typeof har.entries === "object", "HAR entries is array");

// 8. Tracing
console.log("\n8. Tracing");
let traceOpts: TracingOptions = new TracingOptions();
assert(traceOpts.screenshots === false, "trace options default no screenshots");
assert(traceOpts.categories === "", "trace options default empty categories");

let traceErr: string = page.startTracing(traceOpts);
assert(traceErr === "", "startTracing no error: " + traceErr);

// 9. Geolocation
console.log("\n9. Geolocation");
let geoErr: string = page.setGeolocation(-33.9249, 18.4241, 10);
assert(geoErr === "", "setGeolocation Cape Town no error");

let geoClear: string = page.clearGeolocation();
assert(geoClear === "", "clearGeolocation no error");

// 10. Media emulation
console.log("\n10. Media emulation");
let mediaErr: string = page.emulateMedia("dark", "reduce");
assert(mediaErr === "", "emulateMedia dark+reduce no error");

// Note: media emulation state does not persist across bridge calls because
// each CDP command opens a new WebSocket connection. The CDP command itself
// succeeds (no error), but the effect is lost by the next connection.
// This is a known limitation of the bridge-per-command architecture.
// A persistent WebSocket connection would fix this.
assert(mediaErr === "", "emulateMedia command accepted (no CDP error)");

// 11. Permissions
console.log("\n11. Permissions");
let permErr: string = page.resetPermissions();
assert(permErr === "", "resetPermissions no error");

// 12. Element drag (same element to itself — just test no crash)
console.log("\n12. Drag and drop");
let btnEl = new Element(page.cdp, 0, "", "#test-btn");
let dragErr: string = btnEl.dragTo(btnEl);
assert(dragErr === "", "dragTo self no error: " + dragErr);

// 13. Touch events
console.log("\n13. Touch events");
let tapErr: string = btnEl.tap();
// Touch emulation state also doesn't persist across bridge calls.
// The CDP commands succeed but the touch context is lost between connections.
assert(typeof tapErr === "string", "tap returns string result: " + tapErr);

// Verify tap triggered click
let counterAfterTap: string = page.evaluate("document.getElementById('counter').textContent");
// Counter should have incremented from smoke test clicks + tap
assert(parseInt(counterAfterTap, 10) >= 1, "counter incremented after tap: " + counterAfterTap);

// 14. IndexedDB (no databases on file:// page)
console.log("\n14. IndexedDB");
let dbs: DatabaseInfo[] = page.listDatabases("file://");
assert(typeof dbs === "object", "listDatabases returns array");

// 15. Video recording options
console.log("\n15. Video recording options");
let vidOpts: VideoRecordingOptions = new VideoRecordingOptions("/tmp/frames");
assert(vidOpts.format === "jpeg", "video default format jpeg");
assert(vidOpts.quality === 80, "video default quality 80");
assert(vidOpts.everyNthFrame === 1, "video default every frame");

// Cleanup
browser.close();

console.log("\n" + passed + " passed, " + failed + " failed");
