// Native WebSocket E2E test — verifies jst_ws_* FFI against real Chrome CDP.
// Run: jsc test devtools/main/features/browser/browser-sdk/test_native_ws.ts --native
// Requires: chrome --headless --remote-debugging-port=9229

import { nativeWsConnect, nativeWsSendRecv, nativeWsGetEvents, nativeWsClose } from "./cdp_client";

let passed: number = 0;
let failed: number = 0;

function ok(condition: boolean, msg: string): void {
  if (condition) {
    passed = passed + 1;
    console.log("  PASS: " + msg);
  } else {
    failed = failed + 1;
    console.log("  FAIL: " + msg);
  }
}

// ---------------------------------------------------------------------------
// Discover WS URL via TCP HTTP GET /json/version
// ---------------------------------------------------------------------------

function tcpGet(host: string, port: number, path: string): string {
  const handle: number = (jst_tcp_connect as any)(host, port);
  if (handle < 0) return "";
  const req: string = "GET " + path + " HTTP/1.1\r\nHost: " + host + ":" + port + "\r\nConnection: close\r\n\r\n";
  const wrote: number = (jst_tcp_write as any)(handle, req);
  if (wrote < 0) { (jst_tcp_close as any)(handle); return ""; }
  let resp: string = "";
  let chunk: string = (jst_tcp_read as any)(handle);
  while (chunk.length > 0) {
    resp = resp + chunk;
    chunk = (jst_tcp_read as any)(handle);
  }
  (jst_tcp_close as any)(handle);
  return resp;
}

function parseField(json: string, field: string): string {
  // Try both spaced and compact JSON formats
  const key1: string = '"' + field + '": "';
  const key2: string = '"' + field + '":"';
  let key: string = key1;
  let start: number = json.indexOf(key1);
  if (start < 0) {
    key = key2;
    start = json.indexOf(key2);
  }
  if (start < 0) return "";
  const valStart: number = start + key.length;
  const end: number = json.indexOf('"', valStart);
  if (end < 0) return "";
  const extracted: string = json.substring(valStart, end);
  return extracted;
}

function stripHttpHeaders(raw: string): string {
  const idx: number = raw.indexOf("\r\n\r\n");
  if (idx >= 0) {
    const sub: string = raw.substring(idx + 4);
    return sub;
  }
  const idx2: number = raw.indexOf("\n\n");
  if (idx2 >= 0) return raw.substring(idx2 + 2);
  return raw;
}

// ---------------------------------------------------------------------------
// Step 1: discover Chrome browser WS URL
// ---------------------------------------------------------------------------
console.log("1. Discover WS URL via /json/version");
const CDP_PORT: number = 9229;
const versionResp: string = tcpGet("localhost", CDP_PORT, "/json/version");
const jsonBody: string = stripHttpHeaders(versionResp);
const wsUrl: string = parseField(jsonBody, "webSocketDebuggerUrl");
ok(wsUrl.length > 10, "WS URL discovered: " + wsUrl);

if (wsUrl.length <= 10) {
  console.log("\nChrome not running on port " + CDP_PORT + " — start it with:");
  console.log("  chrome --headless --remote-debugging-port=" + CDP_PORT);
  console.log(passed + " passed, " + failed + " failed");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Step 2: connect WebSocket
// ---------------------------------------------------------------------------
console.log("2. jst_ws_connect");
const handle: number = nativeWsConnect(wsUrl, 5000);
ok(handle > 0, "handle > 0: " + handle);
if (handle <= 0) {
  console.log(passed + " passed, " + failed + " failed");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Step 3: Browser.getVersion
// ---------------------------------------------------------------------------
console.log("3. Browser.getVersion");
const versionResult: string = nativeWsSendRecv(handle, '{"method":"Browser.getVersion","params":{}}', 5000);
ok(versionResult.length > 0, "non-empty response");
ok(versionResult.indexOf("product") >= 0 || versionResult.indexOf("Chrome") >= 0,
  "contains product info");
console.log("   " + versionResult.substring(0, 100));

// ---------------------------------------------------------------------------
// Step 4: Target.getTargets
// ---------------------------------------------------------------------------
console.log("4. Target.getTargets");
const targetsResult: string = nativeWsSendRecv(handle, '{"method":"Target.getTargets","params":{}}', 5000);
ok(targetsResult.length > 0, "non-empty response");
ok(targetsResult.indexOf("targetInfos") >= 0, "contains targetInfos");

// ---------------------------------------------------------------------------
// Step 5: Target.createTarget
// ---------------------------------------------------------------------------
console.log("5. Target.createTarget");
const createResult: string = nativeWsSendRecv(handle,
  '{"method":"Target.createTarget","params":{"url":"about:blank"}}', 5000);
ok(createResult.indexOf("targetId") >= 0, "contains targetId");
const targetId: string = parseField(createResult, "targetId");
ok(targetId.length > 0, "targetId extracted: " + targetId);

// ---------------------------------------------------------------------------
// Step 6: Target.attachToTarget
// ---------------------------------------------------------------------------
console.log("6. Target.attachToTarget");
const attachResult: string = nativeWsSendRecv(handle,
  '{"method":"Target.attachToTarget","params":{"targetId":"' + targetId + '","flatten":true}}', 5000);
ok(attachResult.indexOf("sessionId") >= 0, "contains sessionId");
const sessionId: string = parseField(attachResult, "sessionId");
ok(sessionId.length > 0, "sessionId extracted: " + sessionId);

// ---------------------------------------------------------------------------
// Step 7: Runtime.evaluate via sessionId
// ---------------------------------------------------------------------------
console.log("7. Runtime.evaluate via sessionId");
const evalResult: string = nativeWsSendRecv(handle,
  '{"method":"Runtime.evaluate","params":{"expression":"1+1","returnByValue":true},"sessionId":"' + sessionId + '"}',
  5000);
ok(evalResult.indexOf("result") >= 0, "contains result");
ok(evalResult.indexOf('"value":2') >= 0 || evalResult.indexOf('"value": 2') >= 0, "1+1 = 2");
console.log("   " + evalResult.substring(0, 100));

// ---------------------------------------------------------------------------
// Step 8: getEvents
// ---------------------------------------------------------------------------
console.log("8. jst_ws_get_events");
const events: string = nativeWsGetEvents(handle);
ok(events.length >= 2, "returns at least '[]': " + events.substring(0, 40));

// ---------------------------------------------------------------------------
// Step 9: close and verify handle is dead
// ---------------------------------------------------------------------------
console.log("9. jst_ws_close");
nativeWsClose(handle);
const afterClose: string = nativeWsSendRecv(handle,
  '{"method":"Browser.getVersion","params":{}}', 1000);
ok(afterClose.length === 0, "send_recv on closed handle returns empty");

// ---------------------------------------------------------------------------
console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) {
  process.exit(1);
}
