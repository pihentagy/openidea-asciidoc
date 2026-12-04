import { test } from "node:test";
import assert from "node:assert/strict";
import { countWord, locate, wordAt } from "../web/locate.js";

test("the word under the click", () => {
  assert.deepEqual(wordAt("hello wörld!", 8), { word: "wörld", from: 6 });
  assert.equal(wordAt("a  b", 2), null);
});

test("whole words only", () => {
  assert.equal(countWord("cat concat cat", "cat"), 2);
});

test("the n-th occurrence within the block's lines, with fallbacks", () => {
  const lines = ["== cat", "a *cat* and", "| cat | dog"];
  assert.deepEqual(locate(lines, 1, 2, "cat", 0), { line: 1, column: 3 });
  assert.deepEqual(locate(lines, 1, 2, "cat", 1), { line: 2, column: 2 });
  assert.deepEqual(locate(lines, 1, 2, "cat", 5), { line: 2, column: 2 });
  assert.deepEqual(locate(lines, 1, 2, "©", 0), { line: 1, column: 0 });
});
