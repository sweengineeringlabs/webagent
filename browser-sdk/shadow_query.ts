// Shadow-piercing DOM query — JS expression builders used wherever a plain
// document.querySelector(All) might miss an element stamped inside an open
// shadow root. See sweengineeringlabs/webagent#1.
//
// Node-only in practice (only Node-only files call this), but the module
// itself has no runtime dependencies, so it stays WASM-safe: no enums, no
// optional chaining.
//
// escapeForJs is duplicated from cdp_client.ts (rather than imported) so
// that cdp_client.ts can itself use these builders without an import cycle.

function escapeForJs(s: string): string {
  let result: string = "";
  let i: number = 0;
  while (i < s.length) {
    let ch: string = s[i];
    if (ch === "\\") result = result + "\\\\";
    else if (ch === "'") result = result + "\\'";
    else if (ch === "\"") result = result + "\\\"";
    else result = result + ch;
    i = i + 1;
  }
  return result;
}

// Returns a JS *expression* (not a statement) evaluating to the first
// matching element, or null. Tries a plain query first; only on a miss does
// it recurse into open shadow roots (any nesting depth). Drop-in replacement
// for "document.querySelector('SEL')" in any evaluate() string — embed as
// "var el = " + shadowPiercingQueryExpr(selector) + ";".
//
// closed-mode shadow roots are unreachable by design: host.shadowRoot is
// null for them, so this falls through without finding anything — matching
// the platform's own limitation rather than silently mishandling it.
export function shadowPiercingQueryExpr(selector: string): string {
  let escaped: string = escapeForJs(selector);
  return "(function(sel) {" +
    "var direct = document.querySelector(sel);" +
    "if (direct) return direct;" +
    "function search(root) {" +
    "  var hosts = root.querySelectorAll('*');" +
    "  for (var i = 0; i < hosts.length; i++) {" +
    "    var host = hosts[i];" +
    "    if (host.shadowRoot) {" +
    "      var found = host.shadowRoot.querySelector(sel);" +
    "      if (found) return found;" +
    "      var nested = search(host.shadowRoot);" +
    "      if (nested) return nested;" +
    "    }" +
    "  }" +
    "  return null;" +
    "}" +
    "return search(document);" +
    "})('" + escaped + "')";
}

// Same traversal as shadowPiercingQueryExpr, but collects every match across
// the light DOM and all open shadow roots. Drop-in replacement for
// "document.querySelectorAll('SEL')" — embed as
// "var els = " + shadowPiercingQueryAllExpr(selector) + ";" (evaluates to a
// real Array, so ".length" / indexing / further filtering all work on it).
export function shadowPiercingQueryAllExpr(selector: string): string {
  let escaped: string = escapeForJs(selector);
  return "(function(sel) {" +
    "var results = Array.prototype.slice.call(document.querySelectorAll(sel));" +
    "function search(root) {" +
    "  var hosts = root.querySelectorAll('*');" +
    "  for (var i = 0; i < hosts.length; i++) {" +
    "    var host = hosts[i];" +
    "    if (host.shadowRoot) {" +
    "      results = results.concat(Array.prototype.slice.call(host.shadowRoot.querySelectorAll(sel)));" +
    "      search(host.shadowRoot);" +
    "    }" +
    "  }" +
    "}" +
    "search(document);" +
    "return results;" +
    "})('" + escaped + "')";
}
