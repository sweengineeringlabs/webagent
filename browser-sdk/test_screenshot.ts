// Tests for screenshot comparison utilities.

import { pixelsDiffer } from "./screenshot";
import { CompareResult, COMPARE_MATCH, COMPARE_MISMATCH, COMPARE_NEW_BASELINE } from "./types";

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

// 1. pixelsDiffer — identical pixels
console.log("1. Identical pixels");
assert(pixelsDiffer(100, 100, 100, 255, 100, 100, 100, 255) === false, "same RGBA should not differ");

// 2. pixelsDiffer — very different
console.log("2. Very different pixels");
assert(pixelsDiffer(0, 0, 0, 255, 255, 255, 255, 255) === true, "black vs white differs");

// 3. pixelsDiffer — within threshold
console.log("3. Within threshold (<=35)");
assert(pixelsDiffer(100, 100, 100, 255, 110, 110, 110, 255) === false, "10 diff should not differ");
assert(pixelsDiffer(100, 100, 100, 255, 130, 100, 100, 255) === false, "30 diff on R should not differ");
assert(pixelsDiffer(100, 100, 100, 255, 135, 100, 100, 255) === false, "35 diff on R exactly at threshold");

// 4. pixelsDiffer — above threshold
console.log("4. Above threshold (>35)");
assert(pixelsDiffer(100, 100, 100, 255, 136, 100, 100, 255) === true, "36 diff on R should differ");
assert(pixelsDiffer(100, 100, 100, 255, 100, 200, 100, 255) === true, "100 diff on G should differ");

// 5. pixelsDiffer — alpha channel
console.log("5. Alpha channel");
assert(pixelsDiffer(100, 100, 100, 255, 100, 100, 100, 200) === true, "55 diff on alpha differs");
assert(pixelsDiffer(100, 100, 100, 255, 100, 100, 100, 230) === false, "25 diff on alpha within threshold");

// 6. CompareResult helpers
console.log("6. CompareResult helpers");
let match: CompareResult = new CompareResult(COMPARE_MATCH, 0.05, new Uint8Array(0));
assert(match.isMatch() === true, "match isMatch");
assert(match.isNew() === false, "match not isNew");

let newBl: CompareResult = new CompareResult(COMPARE_NEW_BASELINE, 0, new Uint8Array(0));
assert(newBl.isNew() === true, "new baseline isNew");
assert(newBl.isMatch() === false, "new baseline not isMatch");

let mismatch: CompareResult = new CompareResult(COMPARE_MISMATCH, 12.5, new Uint8Array(0));
assert(mismatch.isMatch() === false, "mismatch not isMatch");
assert(mismatch.diffPercentage === 12.5, "mismatch diff percentage");

console.log("\n" + passed + " passed, " + failed + " failed");
