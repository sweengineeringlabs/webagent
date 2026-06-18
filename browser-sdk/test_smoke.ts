// Smoke test — end-to-end test with real Chrome.
// Launches headless Chrome, navigates to test page, queries DOM, takes screenshot.

import { resolve } from "path";
import { writeFileSync, existsSync } from "fs";
import { Browser } from "./browser";
import { Page } from "./page";
import { Element } from "./element";
import { defaultLaunchConfig, LaunchConfig, findChromeBinary } from "./manager";
import { BoundingBox } from "./types";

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
  console.log("Chrome not found — skipping smoke tests.");
  console.log("\n0 passed, 0 failed (skipped)");
  process.exit(0);
}
console.log("Chrome: " + chrome);

let testPage: string = "file:///" + resolve(__dirname, "tests/fixtures/test_page.html").replace(/\\/g, "/");
console.log("Test page: " + testPage);

let browser: Browser = Browser.launch(defaultLaunchConfig());
let page: Page = browser.newPage();

// 1. Navigate to test page
console.log("\n1. Navigate");
let navErr: string = page.goto(testPage);
assert(navErr === "", "navigate succeeded, err: " + navErr);

// 2. Page title
console.log("2. Page title");
let title: string = page.title();
assert(title === "Browser Tool Test Page", "title is correct, got: " + title);

// 3. Query selector
console.log("3. querySelector");
let btn = page.querySelector("#test-btn");
assert(btn !== null, "found #test-btn");

let missing = page.querySelector(".nonexistent");
assert(missing === null, "missing element returns null");

// 4. Element text content
console.log("4. textContent");
let headerEl = new Element(page.cdp, 0, "", ".card__header");
let text: string = headerEl.textContent();
assert(text === "Sample Card", "card header text, got: " + text);

// 5. Computed styles
console.log("5. Computed styles");
let btnBg: string = page.getComputedStyle("#test-btn", "background-color");
assert(btnBg.indexOf("37") >= 0 && btnBg.indexOf("99") >= 0 && btnBg.indexOf("235") >= 0,
  "primary btn bg is blue, got: " + btnBg);

let cardWeight: string = page.getComputedStyle(".card__header", "font-weight");
assert(cardWeight === "700", "card header font-weight is 700, got: " + cardWeight);

// 6. Hidden element
console.log("6. Hidden element");
let hiddenStyle: string = page.getComputedStyle("#hidden-element", "display");
assert(hiddenStyle === "none", "hidden element display:none, got: " + hiddenStyle);

// 7. Element visibility
console.log("7. Element visibility");
let visibleBtn = new Element(page.cdp, 0, "", "#test-btn");
assert(visibleBtn.isVisible() === true, "visible button is visible");

let hiddenEl = new Element(page.cdp, 0, "", "#hidden-element");
assert(hiddenEl.isHidden() === true, "hidden element isHidden");

// 8. Bounding rect
console.log("8. Bounding rect");
let rect: BoundingBox = page.getBoundingRect("#test-btn");
assert(rect.width > 0, "button has width > 0: " + rect.width);
assert(rect.height > 0, "button has height > 0: " + rect.height);

// 9. Element count
console.log("9. Element count");
let btnCount: string = page.evaluate("document.querySelectorAll('.btn').length");
assert(btnCount === "3", "3 buttons on page, got: " + btnCount);

// 10. Click and verify counter
console.log("10. Click interaction");
let clickErr: string = page.click("#test-btn");
assert(clickErr === "", "click succeeded");
let counter: string = page.evaluate("document.getElementById('counter').textContent");
assert(counter === "1", "counter incremented to 1, got: " + counter);

// Click again
page.click("#test-btn");
counter = page.evaluate("document.getElementById('counter').textContent");
assert(counter === "2", "counter incremented to 2, got: " + counter);

// 11. Form interaction
console.log("11. Form interaction");
let nameEl = new Element(page.cdp, 0, "", "#name-input");
nameEl.fill("Test User");
let nameVal: string = nameEl.inputValue();
assert(nameVal === "Test User", "name input filled, got: " + nameVal);

// 12. Disabled state
console.log("12. Disabled state");
let disabledBtn = new Element(page.cdp, 0, "", ".btn--disabled");
assert(disabledBtn.isDisabled() === true, "disabled button isDisabled");
assert(disabledBtn.isEnabled() === false, "disabled button not isEnabled");

// 13. Screenshot
console.log("13. Screenshot");
let b64: string = page.screenshot();
assert(b64.length > 100, "screenshot base64 has data, length: " + b64.length);

// Save screenshot for manual inspection
let ssData: Uint8Array = page.screenshotAsBuffer();
assert(ssData.length > 0, "screenshot buffer has bytes: " + ssData.length);

// 14. Viewport
console.log("14. Viewport");
page.setViewport(800, 600);
let vpSize: number[] = page.getViewportSize();
assert(vpSize[0] === 800, "viewport width set to 800, got: " + vpSize[0]);
assert(vpSize[1] === 600, "viewport height set to 600, got: " + vpSize[1]);

// 15. Browser version
console.log("15. Browser info");
let version: string = browser.version();
assert(version !== "", "browser version is not empty: " + version);

// Cleanup
browser.close();

console.log("\n" + passed + " passed, " + failed + " failed");
