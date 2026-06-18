// Tests for server utilities.

import { extractPortFromUrl, isPortAvailable, findAvailablePort } from "./server";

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

// 1. extractPortFromUrl
console.log("1. extractPortFromUrl");
assert(extractPortFromUrl("http://localhost:3000") === 3000, "http localhost:3000");
assert(extractPortFromUrl("http://localhost:8080/api") === 8080, "http localhost:8080/api");
assert(extractPortFromUrl("http://localhost") === 80, "http no port = 80");
assert(extractPortFromUrl("https://localhost") === 443, "https no port = 443");
assert(extractPortFromUrl("http://127.0.0.1:9222/json") === 9222, "ip with port and path");
assert(extractPortFromUrl("https://example.com:4433") === 4433, "https with port");
assert(extractPortFromUrl("http://host") === 80, "no port = 80");

// 2. isPortAvailable on high port
console.log("2. isPortAvailable");
let highPort: boolean = isPortAvailable(59998);
assert(highPort === true, "high port 59998 should be available, got: " + highPort);

// 3. findAvailablePort
console.log("3. findAvailablePort");
let found: number = findAvailablePort(59990, 10);
assert(found >= 59990 && found < 60000, "found port in range, got: " + found);

console.log("\n" + passed + " passed, " + failed + " failed");
