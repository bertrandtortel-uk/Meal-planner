// The Shop tab: a preview of ordering on Tesco, with made-up products and prices kept only on this screen.
// It calls no server, so it cannot search Tesco, sign in, or touch a basket, a slot or a payment.
import { $, el, say, show, span } from "./common.js";

const money = (pence) => `£${(pence / 100).toFixed(2)}`;

// [aisle, what the recipes need, what it is for, [product, pence, offer], another product to swap to]
const PLANNED = [
  ["Fruit and veg", "Asparagus, 250 g", "Roast asparagus and salmon tray", ["Tesco Asparagus Tips 250g", 200], ["Tesco Finest Asparagus 230g", 275]],
  ["Fruit and veg", "New potatoes, 300 g", "Roast asparagus and salmon tray", ["Tesco New Potatoes 1kg", 125], ["Tesco Finest Jersey Royals 500g", 220]],
  ["Fruit and veg", "Leeks, 3", "Creamy leek and chicken traybake", ["Tesco Leeks 500g", 130], ["Tesco Organic Leeks 350g", 180]],
  ["Fruit and veg", "Lemons, 2", "Two dinners", ["Tesco Lemons 4 Pack", 110], ["Tesco Unwaxed Lemons 3 Pack", 135]],
  ["Meat and fish", "Salmon fillets, 2", "Roast asparagus and salmon tray", ["Tesco 2 Salmon Fillets 240g", 425, "Clubcard £3.75"], ["Tesco Finest 2 Salmon Fillets 220g", 550]],
  ["Meat and fish", "Chicken thighs, 4", "Creamy leek and chicken traybake", ["Tesco Boneless Chicken Thighs 600g", 395], ["Tesco Free Range Chicken Thighs 500g", 525]],
  ["Meat and fish", "Prawns, 200 g", "Courgette and prawn linguine", ["Tesco Raw King Prawns 180g", 325, "Clubcard £2.75"], ["Tesco Frozen King Prawns 400g", 600]],
  ["Chilled", "Crème fraîche, 100 g", "Creamy leek and chicken traybake", ["Tesco Half Fat Crème Fraîche 300ml", 115], ["Tesco Crème Fraîche 300ml", 125]],
  ["Chilled", "Feta, 80 g", "Courgette and feta frittata", ["Tesco Greek Feta 200g", 190], ["Tesco Finest Barrel Aged Feta 200g", 275]],
  ["Cupboard", "Butter beans, 1 can", "Creamy leek and chicken traybake", ["Tesco Butter Beans 400g", 55], ["Napolina Butter Beans 400g", 100]],
  ["Cupboard", "Linguine, 180 g", "Courgette and prawn linguine", ["Tesco Linguine 500g", 75], ["De Cecco Linguine 500g", 190, "Clubcard £1.40"]],
];
const AT_HOME = [
  ["At home", "Eggs, 6", "In your fridge", ["Tesco 6 Free Range Eggs", 165], ["Tesco 12 Free Range Eggs", 300]],
  ["At home", "Olive oil", "In your cupboard", ["Tesco Olive Oil 500ml", 475], ["Filippo Berio Olive Oil 500ml", 650]],
];
const SLOTS = [
  ["Sat 9–10am", 450], ["Sat 6–7pm", 350], ["Sun 10–11am", 450], ["Mon 8–9pm", 150],
];

const fresh = () => [...PLANNED, ...AT_HOME].map(([aisle, need, why, first, second]) => ({
  aisle, need, why, choices: [first, second], choice: 0, quantity: 1, wanted: aisle !== "At home", open: false,
}));

let items = fresh();
let slot = null;
let filling; // the timer while the pretend basket fills
let filled = false;

/** What one pack costs, with the Clubcard price where there is one. */
const price = ([, pence, offer]) => (offer ? Math.round(Number(offer.split("£")[1]) * 100) : pence);
const chosen = (item) => item.choices[item.choice];
const basket = () => items.filter((item) => item.wanted);
const total = () => basket().reduce((sum, item) => sum + price(chosen(item)) * item.quantity, 0);
const count = () => basket().reduce((sum, item) => sum + item.quantity, 0);

function quantity(item) {
  const step = (by) => () => {
    item.quantity = Math.min(9, Math.max(1, item.quantity + by));
    render();
  };
  return el(
    "div",
    { className: "stepper" },
    el("button", { type: "button", "aria-label": "One fewer", onclick: step(-1), disabled: item.quantity === 1 }, "−"),
    span("", String(item.quantity)),
    el("button", { type: "button", "aria-label": "One more", onclick: step(1) }, "+"),
  );
}

function row(item) {
  const [name, pence, offer] = chosen(item);
  const tick = el("input", { type: "checkbox", checked: item.wanted, "aria-label": `Buy ${name}` });
  tick.onchange = () => {
    item.wanted = tick.checked;
    render();
  };
  const change = el("button", { type: "button", className: "quiet", "aria-expanded": String(item.open) }, item.open ? "Done" : "Change");
  change.onclick = () => {
    item.open = !item.open;
    render();
  };
  return el(
    "li",
    { className: item.wanted ? "shop-row" : "shop-row off" },
    tick,
    el(
      "div",
      { className: "text" },
      span("main", name),
      span("detail", `${item.need} · ${item.why}`),
      offer && span("offer", offer),
      el("div", { className: "shop-actions" }, change, item.quantity > 1 && span("detail", `× ${item.quantity}`)),
      item.open && el(
        "div",
        { className: "swap" },
        ...item.choices.map((product, i) =>
          el(
            "button",
            {
              type: "button",
              "aria-pressed": String(i === item.choice),
              onclick: () => {
                item.choice = i;
                item.wanted = true;
                render();
              },
            },
            span("", product[0]),
            span("", money(price(product))),
          ),
        ),
        quantity(item),
      ),
    ),
    el("div", { className: "cost" }, money(price(chosen(item)) * item.quantity), offer && el("s", {}, money(pence * item.quantity))),
  );
}

function renderList() {
  const aisles = [...new Set(items.map((item) => item.aisle))];
  $("shop-items").replaceChildren(
    ...aisles.flatMap((aisle) => [
      el("h2", {}, aisle === "At home" ? "Probably at home already" : aisle),
      el("ul", { className: "rows" }, ...items.filter((item) => item.aisle === aisle).map(row)),
    ]),
  );
  $("shop-total").textContent = money(total());
  $("shop-count").textContent = `${count()} item${count() === 1 ? "" : "s"}, estimated`;
  $("shop-send").disabled = !count() || Boolean(filling);
}

function renderBasket() {
  const fee = slot === null ? 0 : SLOTS[slot][1];
  $("basket-summary").textContent = `${count()} item${count() === 1 ? "" : "s"} added · ${money(total())}`;
  $("basket-slots").replaceChildren(
    ...SLOTS.map(([time, pence], i) =>
      el(
        "button",
        {
          type: "button",
          "aria-pressed": String(i === slot),
          onclick: () => {
            slot = i;
            renderBasket();
          },
        },
        `${time} · ${money(pence)}`,
      ),
    ),
  );
  $("basket-items").replaceChildren(
    ...basket().map((item) =>
      el(
        "li",
        {},
        span("", `${item.quantity > 1 ? `${item.quantity} × ` : ""}${chosen(item)[0]}`),
        span("", money(price(chosen(item)) * item.quantity)),
      ),
    ),
  );
  $("basket-groceries").textContent = money(total());
  $("basket-fee").textContent = slot === null ? "Pick a slot" : money(fee);
  $("basket-total").textContent = money(total() + fee);
  say("basket-message", "");
}

/** Shows the list or the filled basket. */
function render() {
  $("shop-list").hidden = filled;
  $("shop-basket").hidden = !filled;
  if (filled) renderBasket();
  else renderList();
}

export async function openShop() {
  render();
  show("shop");
}

$("shop-send").addEventListener("click", () => {
  const names = basket().map((item) => chosen(item)[0]);
  let done = 0;
  $("shop-send").disabled = true;
  const next = () => {
    if (done === names.length) {
      filling = undefined;
      filled = true;
      say("shop-message", "");
      render();
      window.scrollTo({ top: 0 });
      return;
    }
    say("shop-message", `Pretending to add ${++done} of ${names.length}: ${names[done - 1]}`);
    filling = setTimeout(next, 200);
  };
  next();
});
$("basket-back").addEventListener("click", () => {
  filled = false;
  render();
  window.scrollTo({ top: 0 });
});
$("basket-checkout").addEventListener("click", () =>
  say("basket-message", "Demo only. The real button would open your Tesco basket, where you check it and pay."),
);
$("shop-reset").addEventListener("click", () => {
  clearTimeout(filling);
  filling = undefined;
  filled = false;
  items = fresh();
  slot = null;
  say("shop-message", "");
  render();
  window.scrollTo({ top: 0 });
});
