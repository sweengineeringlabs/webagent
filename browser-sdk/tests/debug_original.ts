// Debug why the original SWE Studio doesn't mount

import { writeFileSync } from "fs";
import { Browser, launchBrowser } from "../browser";
import { Page } from "../page";
import { defaultLaunchConfig, findChromeBinary } from "../manager";

let chrome: string = findChromeBinary();
if (chrome === "") { console.log("Chrome not found"); process.exit(0); }

let browser: Browser = launchBrowser(defaultLaunchConfig());
let page: Page = browser.newPage();
page.setViewport(1440, 900);

// Capture console errors
page.evaluate("window.__consoleErrors = []; var origError = console.error; console.error = function() { window.__consoleErrors.push(Array.from(arguments).join(' ')); origError.apply(console, arguments); };");

page.goto("http://localhost:5173");
page.waitForTimeout(15000);

// Check errors
let errors: string = page.evaluate("JSON.stringify(window.__consoleErrors || [])");
console.log("Console errors:");
console.log(errors);

// Check error-info div
let errorInfo: string = page.evaluate("document.getElementById('error-info') ? document.getElementById('error-info').innerHTML : 'no error-info'");
console.log("\nError info div:");
console.log(errorInfo);

// Check root content
let rootHtml: string = page.evaluate("document.getElementById('root').innerHTML.substring(0, 500)");
console.log("\nRoot HTML (500 chars):");
console.log(rootHtml);

// Screenshot
let b64: string = page.screenshot();
let buf: Buffer = Buffer.from(b64, "base64");
writeFileSync("C:\\phd-systems\\swe-studio\\jsc-ui\\apps\\workbench\\screenshots\\original_debug.png", buf);
console.log("\nScreenshot saved");

browser.close();
