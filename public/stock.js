// The Stock tab: what is in the fridge, freezer and cupboards, read from photos or typed in.
// The kitchen equipment sits at its top.
import { $, api, attempt, el, formatDate, localToday, onConfirmedClick, say, show, span } from "./common.js";
import { loadKitchen } from "./kitchen.js";

const PLACES = ["Fridge", "Freezer", "Cupboard"];
const MAX_PHOTOS = 4;
/** Long side in pixels of the photo that is sent: enough to read labels, and cheap. */
const PHOTO_SIDE = 1568;
/** A use-by date this many days away or less is flagged. */
const SOON = 3;

let data = { items: [], photos: {}, ai: {} };
let place = "Fridge";
let picked = []; // photos waiting to be read: { base64, takenAt }
let review = null; // what Claude saw, until the user saves or drops it: { place, takenAt, items, cost }
let busy = false;
let editing = null; // the item on screen, or null when adding

const dayNumber = (date) => Date.parse(`${date}T12:00:00Z`) / 86_400_000;
const localDay = (moment) => {
  const d = new Date(moment);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const ago = (moment) => {
  const days = dayNumber(localToday()) - dayNumber(localDay(moment));
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 30 ? `${days} days ago` : formatDate(localDay(moment));
};

/** What to flag about a use-by date, if anything. */
function expiry(item) {
  if (!item.expires) return null;
  const left = dayNumber(item.expires) - dayNumber(localToday());
  if (left < 0) return { urgent: true, text: `Expired ${formatDate(item.expires)}` };
  if (left > SOON) return { urgent: false, text: `Use by ${formatDate(item.expires)}` };
  return { urgent: true, text: left === 0 ? "Use today" : left === 1 ? "Use by tomorrow" : `Use in ${left} days` };
}

function itemTile(item, withPlace) {
  const flag = expiry(item);
  const inPhoto = item.photoAt && `in photo ${ago(item.photoAt)}`;
  // Said only when it adds something to the photo's date.
  const updated = (!item.photoAt || localDay(item.photoAt) !== localDay(item.updatedAt)) && `updated ${ago(item.updatedAt)}`;
  return el(
    "li",
    {},
    el(
      "button",
      { type: "button", className: "tile", onclick: () => openItem(item) },
      el(
        "span",
        { className: "text" },
        flag?.urgent && span("label flag", flag.text),
        span("main", item.name),
        span("detail", [withPlace && item.place, item.amount, !flag?.urgent && flag?.text, inPhoto, updated].filter(Boolean).join(" · ")),
      ),
    ),
  );
}

function renderList() {
  const urgent = data.items.filter((i) => expiry(i)?.urgent);
  const sections = [];
  if (urgent.length) {
    sections.push(el("h2", {}, "Use soon"), el("ul", { className: "cards" }, ...urgent.map((i) => itemTile(i, true))));
  }
  for (const where of PLACES) {
    const all = data.items.filter((i) => i.place === where);
    // What is flagged is already shown at the top.
    const items = all.filter((i) => !expiry(i)?.urgent);
    const taken = data.photos[where];
    if (!all.length && !taken) continue;
    sections.push(
      el("h2", { className: "day-title" }, where, span("side", taken ? `Photo ${ago(taken)}` : "Not photographed")),
      items.length
        ? el("ul", { className: "cards" }, ...items.map((i) => itemTile(i, false)))
        : el("p", { className: "hint" }, all.length ? "All under Use soon." : "Nothing listed."),
    );
  }
  if (!sections.length) sections.push(el("p", { className: "hint" }, "Nothing listed yet. Take a photo, or add items by hand."));
  $("stock-list").replaceChildren(...sections);
}

function renderCapture() {
  for (const button of $("stock-places").children) button.setAttribute("aria-pressed", String(button.textContent === place));
  const { ready, spent, limit } = data.ai;
  $("stock-capture").hidden = Boolean(review);
  $("stock-camera-block").hidden = !ready;
  $("stock-hint").textContent = ready
    ? `Photos are read by Claude and not kept. A few cents each time; $${spent.toFixed(2)} of $${limit.toFixed(2)} used this month.`
    : "To read photos here, set up the API key in Settings. Or send the photos to Claude in a chat and ask it to update your stock.";
  $("stock-thumbs").replaceChildren(...picked.map((p, i) => el("img", { src: `data:image/jpeg;base64,${p.base64}`, alt: `Photo ${i + 1}` })));
  $("stock-picked").hidden = !picked.length;
  $("stock-read").textContent = picked.length === 1 ? "Read the photo" : `Read ${picked.length} photos`;
  for (const id of ["stock-read", "stock-take", "stock-choose", "stock-clear"]) $(id).disabled = busy;
}

/** A row of the list Claude made, which the user can correct or untick. */
function reviewRow(item) {
  return el(
    "li",
    { className: "review-row" },
    el("input", { type: "checkbox", checked: true, "aria-label": `Keep ${item.name}` }),
    el(
      "div",
      {},
      el("input", { className: "review-name", value: item.name, maxLength: 80, "aria-label": "Food" }),
      el(
        "div",
        { className: "fields" },
        el("input", { className: "review-amount", value: item.amount, maxLength: 40, placeholder: "Amount", "aria-label": "Amount" }),
        el("input", { className: "review-expires", type: "date", value: item.expires ?? "", "aria-label": "Use by (optional)" }),
      ),
    ),
  );
}

function renderReview() {
  $("stock-review").hidden = !review;
  $("stock-list").hidden = Boolean(review);
  $("stock-add").hidden = Boolean(review);
  if (!review) return;
  const seen = new Set(review.items.map((i) => i.name.toLowerCase()));
  const missing = data.items.filter((i) => i.place === review.place && !seen.has(i.name.toLowerCase()));
  $("review-title").textContent = `Seen in the ${review.place.toLowerCase()}`;
  $("review-hint").textContent = review.items.length
    ? `Correct anything wrong and untick what to leave out. Dates are optional. This cost $${review.cost.toFixed(2)}.`
    : "No food could be made out. Try a closer or brighter photo.";
  $("review-items").replaceChildren(...review.items.map(reviewRow));
  $("review-gone-block").hidden = !missing.length;
  $("review-gone").replaceChildren(
    ...missing.map((i) =>
      el("li", {}, el("label", { className: "check" }, el("input", { type: "checkbox", value: i.id }), span("", i.name))),
    ),
  );
}

async function load() {
  data = await api("GET", "/stock");
}

function render() {
  renderCapture();
  renderList();
}

export async function openStock(message = "") {
  await Promise.all([load(), loadKitchen()]);
  render();
  // A review in progress is left as it is, with anything typed into it.
  if ($("stock-review").hidden) renderReview();
  say("stock-message", typeof message === "string" ? message : "");
  show("stock");
}

/** The photo, turned the right way up, made small, as base64 JPEG. */
async function shrink(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = el("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
}

async function pick(input) {
  const files = [...input.files];
  input.value = "";
  say("stock-message", "");
  try {
    for (const file of files.slice(0, MAX_PHOTOS - picked.length)) {
      // The file's date is when the photo was taken: now for the camera, earlier for one from the gallery.
      picked.push({ base64: await shrink(file), takenAt: file.lastModified || Date.now() });
    }
    if (picked.length === MAX_PHOTOS) say("stock-message", `That is ${MAX_PHOTOS} photos, the most at once.`);
  } catch {
    say("stock-message", "That photo could not be opened. Try a JPEG.", true);
  }
  renderCapture();
}

for (const button of $("stock-places").children) {
  button.addEventListener("click", () => {
    place = button.textContent;
    renderCapture();
  });
}
$("stock-take").addEventListener("click", () => $("stock-camera").click());
$("stock-choose").addEventListener("click", () => $("stock-files").click());
for (const id of ["stock-camera", "stock-files"]) $(id).addEventListener("change", (event) => pick(event.target));
$("stock-clear").addEventListener("click", () => {
  picked = [];
  say("stock-message", "");
  renderCapture();
});

$("stock-read").addEventListener("click", async () => {
  const sent = picked;
  const where = place;
  busy = true;
  renderCapture();
  say("stock-message", "Reading… this can take a minute. Keep the app open.");
  await attempt("stock-message", async () => {
    const result = await api("POST", "/stock/scan", { place: where, photos: sent.map((p) => p.base64) });
    // The oldest of them, so that the list never looks fresher than it is.
    const takenAt = new Date(Math.min(...sent.map((p) => p.takenAt))).toISOString();
    review = { ...result, place: where, takenAt };
    picked = [];
    await load();
    renderList();
    renderReview();
    say("stock-message", "");
  });
  busy = false;
  renderCapture();
});

function closeReview() {
  review = null;
  renderCapture();
  renderReview();
}

$("review-drop").addEventListener("click", () => {
  closeReview();
  say("stock-message", "Nothing was changed.");
});

$("review-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const items = [...$("review-items").children]
    .filter((row) => row.querySelector('[type="checkbox"]').checked)
    .map((row) => ({
      name: row.querySelector(".review-name").value.trim(),
      amount: row.querySelector(".review-amount").value.trim(),
      expires: row.querySelector(".review-expires").value || null,
    }))
    .filter((item) => item.name);
  const gone = [...$("review-gone").querySelectorAll("input:checked")].map((box) => box.value);
  $("review-save").disabled = true;
  await attempt("review-message", async () => {
    await api("POST", "/stock/confirm", { place: review.place, takenAt: review.takenAt, items, gone });
    closeReview();
    say("review-message", "");
    await openStock("Stock updated.");
  });
  $("review-save").disabled = false;
});

function openItem(item) {
  editing = item;
  $("item-title").textContent = item?.name ?? "Add an item";
  $("item-name").value = item?.name ?? "";
  $("item-place").value = item?.place ?? place;
  $("item-amount").value = item?.amount ?? "";
  $("item-expires").value = item?.expires ?? "";
  $("item-seen").textContent = item
    ? [item.photoAt && `Last in a photo ${ago(item.photoAt)}`, `Updated ${ago(item.updatedAt)}`].filter(Boolean).join(" · ")
    : "";
  $("item-delete").hidden = !item;
  say("item-message", "");
  show("stock-item");
}

$("stock-add").addEventListener("click", () => openItem(null));
$("item-back").addEventListener("click", () => attempt("item-message", () => openStock()));

$("item-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const entry = {
    place: $("item-place").value,
    name: $("item-name").value.trim(),
    amount: $("item-amount").value.trim(),
    expires: $("item-expires").value || null,
  };
  $("item-save").disabled = true;
  await attempt("item-message", async () => {
    if (editing) await api("PUT", `/stock/${editing.id}`, entry);
    else await api("POST", "/stock", entry);
    await openStock("Saved.");
  });
  $("item-save").disabled = false;
});

onConfirmedClick($("item-delete"), () => "Tap again to remove", () =>
  attempt("item-message", async () => {
    await api("DELETE", `/stock/${editing.id}`);
    await openStock("Removed.");
  }),
);
