// Kitchen equipment, a fold-away section of the Stock tab: what the user cooks with.
import { $, api, attempt, el, say } from "./common.js";

const EQUIPMENT = [
  "Oven", "Hob", "Thermomix", "Air fryer", "Microwave", "Slow cooker", "Pressure cooker", "Rice cooker", "Barbecue", "Blender",
];

const chips = () => [...$("kitchen-equipment").children];
const ticked = () => chips().filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.textContent);
/** How many are ticked, readable with the section closed. */
const count = () => {
  const n = ticked().length;
  $("kitchen").querySelector("summary .side").textContent = n ? `${n} ticked` : "None ticked";
};
let saved = ""; // the note as last saved, so that an unsaved one is not lost by a tap
let queue = Promise.resolve(); // saves go one at a time, so that the last tap wins

function save(done) {
  const entry = {
    equipment: ticked(),
    notes: $("kitchen-notes").value,
  };
  queue = queue.then(() =>
    attempt("kitchen-message", async () => {
      await api("PUT", "/kitchen", entry);
      saved = entry.notes;
      say("kitchen-message", done);
    }),
  );
}

$("kitchen-equipment").replaceChildren(
  ...EQUIPMENT.map((name) =>
    el(
      "button",
      {
        type: "button",
        "aria-pressed": "false",
        onclick: (event) => {
          const chip = event.currentTarget;
          chip.setAttribute("aria-pressed", String(chip.getAttribute("aria-pressed") !== "true"));
          count();
          save("Saved.");
        },
      },
      name,
    ),
  ),
);

$("kitchen-form").addEventListener("submit", (event) => {
  event.preventDefault();
  save("Saved.");
});

export async function loadKitchen() {
  await queue;
  const { equipment, notes } = await api("GET", "/kitchen");
  for (const chip of chips()) chip.setAttribute("aria-pressed", String(equipment.includes(chip.textContent)));
  if ($("kitchen-notes").value === saved) $("kitchen-notes").value = saved = notes;
  count();
  say("kitchen-message", "");
}
