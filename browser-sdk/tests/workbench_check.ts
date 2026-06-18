// Screenshot the workbench page for visual verification.

import { writeFileSync } from "fs";
import { Browser, launchBrowser } from "../browser";
import { Page } from "../page";
import { defaultLaunchConfig, findChromeBinary } from "../manager";

let chrome: string = findChromeBinary();
if (chrome === "") { console.log("Chrome not found"); process.exit(0); }

let browser: Browser = launchBrowser(defaultLaunchConfig());
let page: Page = browser.newPage();
page.setViewport(1440, 900);
page.goto("http://localhost:8092");
page.waitForTimeout(2000);

// Clear localStorage to get fresh state, then reload
page.evaluate("localStorage.clear(); void(0)");
page.goto("http://localhost:8092");
page.waitForTimeout(5000);

// Verify loaded
let title: string = page.evaluate("document.querySelector('.fb-toolbar') ? 'OK' : 'MISSING'");
console.log("Toolbar: " + title);

function saveScreenshot(pg: Page, name: string): void {
  let b64: string = pg.screenshot();
  if (b64 === "") { console.log("  screenshot empty for " + name); return; }
  let buf: Buffer = Buffer.from(b64, "base64");
  let path: string = "C:\\phd-systems\\swe-studio\\jsc-ui\\apps\\workbench\\screenshots\\" + name + ".png";
  writeFileSync(path, buf);
  console.log("  saved " + path + " (" + String(buf.length) + " bytes)");
}

// PM landing
saveScreenshot(page, "pm_landing");

// SDLC implementation
page.evaluate("window.__onWorkflowSelect('sdlc'); void(0)");
page.waitForTimeout(2000);
page.evaluate("window.__onContextSelect('implementation'); void(0)");
page.waitForTimeout(1000);
saveScreenshot(page, "sdlc_implementation");

// Innovation Lab
page.evaluate("window.__onWorkflowSelect('innovation-lab'); void(0)");
page.waitForTimeout(1500);
saveScreenshot(page, "innovation_lab");

browser.close();
console.log("Done");
