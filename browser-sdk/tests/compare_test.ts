// Side-by-side comparison: SWE Studio original (5173) vs workbench (8092)

import { writeFileSync } from "fs";
import { Browser, launchBrowser } from "../browser";
import { Page } from "../page";
import { defaultLaunchConfig, findChromeBinary } from "../manager";

let chrome: string = findChromeBinary();
if (chrome === "") { console.log("Chrome not found"); process.exit(0); }

let browser: Browser = launchBrowser(defaultLaunchConfig());
let dir: string = "C:\\phd-systems\\swe-studio\\jsc-ui\\apps\\workbench\\screenshots\\";

function save(pg: Page, name: string): void {
  let b64: string = pg.screenshot();
  if (b64 === "") { console.log("  empty: " + name); return; }
  let buf: Buffer = Buffer.from(b64, "base64");
  writeFileSync(dir + name + ".png", buf);
  console.log("  saved " + name + ".png (" + String(buf.length) + " bytes)");
}

// --- Original SWE Studio (port 5173) ---
console.log("\nOriginal SWE Studio (localhost:5173):");
let origPage: Page = browser.newPage();
origPage.setViewport(1440, 900);
origPage.goto("http://localhost:5173");
origPage.waitForTimeout(8000);

// Clear and reload for fresh state
origPage.evaluate("localStorage.clear(); void(0)");
origPage.goto("http://localhost:5173");
origPage.waitForTimeout(8000);

let origLoaded: string = origPage.evaluate("document.querySelector('.fb-toolbar') ? 'OK' : document.body.innerHTML.substring(0, 200)");
console.log("  Toolbar: " + origLoaded);
save(origPage, "original_pm_landing");

// Switch to SDLC implementation
origPage.evaluate("if(window.__ZUSTAND_WORKFLOW_STORE__) { var s = window.__ZUSTAND_WORKFLOW_STORE__.getState(); s.setActiveWorkflow('sdlc'); s.setActiveContext('implementation'); s.setActivePreset('sdlc-impl-coding'); } void(0)");
origPage.waitForTimeout(3000);
save(origPage, "original_sdlc_impl");

origPage.close();

// --- Workbench (port 8092) ---
console.log("\nWorkbench (localhost:8092):");
let wbPage: Page = browser.newPage();
wbPage.setViewport(1440, 900);
wbPage.goto("http://localhost:8092");
wbPage.waitForTimeout(2000);
wbPage.evaluate("localStorage.clear(); void(0)");
wbPage.goto("http://localhost:8092");
wbPage.waitForTimeout(5000);

let wbLoaded: string = wbPage.evaluate("document.querySelector('.fb-toolbar') ? 'OK' : 'MISSING'");
console.log("  Toolbar: " + wbLoaded);
save(wbPage, "workbench_pm_landing");

// Switch to SDLC implementation
wbPage.evaluate("window.__onWorkflowSelect('sdlc'); void(0)");
wbPage.waitForTimeout(2000);
wbPage.evaluate("window.__onContextSelect('implementation'); void(0)");
wbPage.waitForTimeout(1000);
save(wbPage, "workbench_sdlc_impl");

wbPage.close();

browser.close();
console.log("\nDone — compare screenshots in jsc-ui/apps/workbench/screenshots/");
