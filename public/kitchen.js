// The Kitchen tab: the equipment the user cooks with, and which type of each.
import { $, api, attempt, el, say, show } from "./common.js";

const EQUIPMENT = [
  "Oven", "Hob", "Thermomix", "Air fryer", "Microwave", "Slow cooker", "Pressure cooker", "Rice cooker", "Barbecue", "Blender",
];

const chips = () => [...$("kitchen-equipment").children];
const ticked = () => chips().filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.textContent);
let saved = ""; // the note as last saved, so that an unsaved one is not lost by a tap
let queue = Promise.resolve(); // saves go one at a time, so that the last tap wins

let choices = {}; // the types of each, from the app
const types = {}; // the type chosen for each

/** A type choice for each ticked item. */
function showTypes() {
  $("kitchen-types").replaceChildren(
    ...ticked().filter((name) => choices[name]).map((name) => {
      const id = `kitchen-type-${name.toLowerCase().replaceAll(" ", "-")}`;
      const select = el(
        "select",
        {
          id,
          onchange: (event) => {
            if (event.currentTarget.value) types[name] = event.currentTarget.value;
            else delete types[name];
            save("Saved.");
          },
        },
        el("option", { value: "" }, "Not sure"),
        ...choices[name].map((type) => el("option", { value: type }, type)),
      );
      select.value = types[name] ?? "";
      return el("div", {}, el("label", { for: id }, `${name} type`), select);
    }),
  );
}

function save(done) {
  const entry = {
    equipment: ticked(),
    types: { ...types },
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
          showTypes();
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
  const kitchen = await api("GET", "/kitchen");
  const { equipment, notes } = kitchen;
  choices = kitchen.choices;
  for (const name of Object.keys(types)) delete types[name];
  Object.assign(types, kitchen.types);
  for (const chip of chips()) chip.setAttribute("aria-pressed", String(equipment.includes(chip.textContent)));
  if ($("kitchen-notes").value === saved) $("kitchen-notes").value = saved = notes;
  showTypes();
  say("kitchen-message", "");
  show("kitchen");
}
