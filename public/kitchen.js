// The Kitchen tab: the equipment the user cooks with.
import { $, api, attempt, el, say, show } from "./common.js";

const EQUIPMENT = [
  "Oven", "Hob", "Thermomix", "Air fryer", "Microwave", "Slow cooker", "Pressure cooker", "Rice cooker", "Barbecue", "Blender",
];

const chips = () => [...$("kitchen-equipment").children];
let saved = ""; // the note as last saved, so that an unsaved one is not lost by a tap
let queue = Promise.resolve(); // saves go one at a time, so that the last tap wins

function save(done) {
  const entry = {
    equipment: chips().filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.textContent),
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

export async function openKitchen() {
  await queue;
  const { equipment, notes } = await api("GET", "/kitchen");
  for (const chip of chips()) chip.setAttribute("aria-pressed", String(equipment.includes(chip.textContent)));
  if ($("kitchen-notes").value === saved) $("kitchen-notes").value = saved = notes;
  say("kitchen-message", "");
  show("kitchen");
}
