// DDAS map types — mirrors the compiler's DomAddressMap schema.

export interface ElementDescriptor {
  type: string;
  input_type?: string;
  label?: string;
  required?: boolean;
  feature: string;
  component: string;
  file: string;
}

export interface DomAddressMap {
  app: string;
  version: string;
  schema: string;
  generated: string;
  elements: Record<string, ElementDescriptor>;
}

export type ActionCondition = "exists" | "visible" | "hidden" | "contains" | "equals" | "empty";
export type WaitCondition = "exists" | "visible" | "hidden";

export interface ActionResult {
  success: boolean;
  error?: string;
  elementId: string;
  action: string;
  timestamp: number;
}

export interface ActionLogEntry {
  agentId: string;
  elementId: string;
  action: string;
  params: Record<string, unknown>;
  result: ActionResult;
  timestamp: number;
}

/** Type compatibility rules for V7 validation. */
export let CLICK_TYPES: string[] = ["button", "a", "input", "select", "textarea"];
export let FILL_TYPES: string[] = ["input", "textarea"];
export let SELECT_TYPES: string[] = ["select"];
export let CHECK_TYPES: string[] = ["input"];

/** Difference between two `DomAddressMap`s — what's declared vs what's rendered. */
export interface MapDiff {
  /** IDs declared in the build-time map but not present in the live DOM. */
  missingInDom: string[];
  /** `data-ddas-id` values present in the live DOM but not declared in the map. */
  missingInMap: string[];
  /** IDs present in both maps where the descriptor `type` disagrees. */
  typeMismatches: TypeMismatch[];
  /** IDs present in both maps with matching `type`. */
  matched: string[];
}

export interface TypeMismatch {
  id: string;
  declared: string;
  observed: string;
}

/** Options to [`DomAgent.load`] — opt in to extra contract-integrity checks at load time. */
export interface LoadOptions {
  /**
   * Run V1/V2 grammar validation against every entry in the loaded map at
   * load time, instead of waiting for the first per-action call. Catches
   * schema corruption at session start.
   */
  strictGrammar?: boolean;
  /**
   * After loading the map, scan the live DOM and refuse to load if the
   * declared map and observed elements disagree (any `missingInDom`,
   * `missingInMap`, or `typeMismatches`).
   */
  strictDom?: boolean;
}
