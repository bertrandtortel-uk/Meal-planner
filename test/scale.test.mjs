import assert from "node:assert/strict";
import { test } from "node:test";
import { scaleLine } from "../public/scale.js";

test("amounts at the start of an ingredient line are scaled", () => {
  const cases = [
    ["300 g leeks, sliced", 1.5, "450 g leeks, sliced"],
    ["2 x 400 g tins tomatoes", 2, "4 x 400 g tins tomatoes"],
    ["1,000 g potatoes", 0.5, "500 g potatoes"],
    ["1/2 lemon", 3, "1½ lemon"],
    ["1 1/2 tsp salt", 2, "3 tsp salt"],
    ["1½ tbsp oil", 2, "3 tbsp oil"],
    ["2-3 cloves garlic", 2, "4-6 cloves garlic"],
    ["2 to 3 sprigs thyme", 0.5, "1 to 1½ sprigs thyme"],
    ["- 50g butter", 0.5, "- 25g butter"],
    ["1 egg", 0.1, "¼ egg"],
    ["Salt, to taste", 4, "Salt, to taste"],
    ["juice of 1 lemon", 4, "juice of 1 lemon"],
    ["2 eggs", 1, "2 eggs"],
  ];
  for (const [line, factor, wanted] of cases) assert.equal(scaleLine(line, factor), wanted, `${line} × ${factor}`);
});
