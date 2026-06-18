// @dom-address — Deterministic DOM Addressing System agent API.
//
// Usage:
//   import { DomAgent } from "@dom-address";
//   const ui = new DomAgent(page, "my-agent");
//
//   // Build-time contract — load the map `justw generate app` wrote.
//   ui.load("/dom-address-map.json");
//   ui.fill("app:feature:component:email-input", "user@test.com");
//   ui.click("app:feature:component:submit-button");
//
//   // Runtime contract — verify the loaded map matches the live DOM.
//   ui.load("/dom-address-map.json", { strictGrammar: true, strictDom: true });
//
//   // Runtime contract — derive a map from the live DOM (no build step).
//   const observed = ui.scanLiveDom();
//   const drift = DomAgent.diffMaps(declared, observed);

export { DomAgent } from "./agent";
export {
  DomAddressMap, ElementDescriptor, ActionResult, ActionLogEntry,
  ActionCondition, WaitCondition, LoadOptions, MapDiff, TypeMismatch,
} from "./types";
