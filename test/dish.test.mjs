// The badges on each dish, and the app's own recipes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOUSE_RECIPES } from "../src/house-recipes.ts";
import { equipmentOf, healthOf } from "../public/dish.js";

test("every one of the app's recipes keeps its equipment once saved, and names its vegetable", () => {
  for (const r of HOUSE_RECIPES) {
    const { equipment, ...saved } = r;
    assert.deepEqual(equipmentOf(saved).sort(), [...equipment].sort(), r.name);
    assert.ok(`${r.name}\n${r.ingredients}`.toLowerCase().includes(r.vegetable.toLowerCase()), r.name);
  }
  assert.equal(new Set(HOUSE_RECIPES.map((r) => r.name)).size, HOUSE_RECIPES.length);
});

test("a vegetable soup rates above sausage pasta, and nothing is said without ingredients", () => {
  const of = (name) => healthOf(HOUSE_RECIPES.find((r) => r.name === name));
  assert.equal(of("Butternut squash and red lentil soup"), 3);
  assert.ok(of("Fennel and sausage pasta") < 3);
  assert.equal(healthOf({ kcal: 800, protein: 6, ingredients: "200 g puff pastry\n100 g sugar\n200 ml double cream" }), 1);
  assert.equal(healthOf({ kcal: 300, ingredients: "" }), null);
});
