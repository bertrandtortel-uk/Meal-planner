// The Shop tab: a preview of ordering on Tesco. The list, slots and basket are made up and kept only on this
// screen. Products, photos and prices come from the public Tesco search: no sign-in, so no basket or payment.
import { $, api, attempt, el, say, show, span } from "./common.js";

const money = (pence) => `£${(pence / 100).toFixed(2)}`;
const SLOTS = [
  ["Sat 9–10am", 450], ["Sat 6–7pm", 350], ["Sun 10–11am", 450], ["Mon 8–9pm", 150],
];

let items = []; // the list, each line with its Tesco products once found
let loading = false;
let run = 0; // goes up on a fresh start, so that an earlier search's answers are dropped
let slot = null;
let filling; // the timer while the pretend basket fills
let filled = false;

const chosen = (item) => item.products?.[item.choice];
const basket = () => items.filter((item) => item.wanted && chosen(item));
const sum = (of) => basket().reduce((total, item) => total + of(chosen(item)) * item.quantity, 0);
const total = () => sum((product) => product.pay);
const count = () => basket().reduce((all, item) => all + item.quantity, 0);

function choose(item, i) {
  item.choice = i;
  item.quantity = item.products[i].packs;
}

/** Looks up the lines still without products, one after another. */
async function search() {
  if (loading) return;
  loading = true;
  const mine = run;
  await attempt("shop-message", async () => {
    say("shop-message", "");
    if (!items.length) {
      const list = await api("GET", "/shop");
      if (mine !== run) return;
      items = list.items.map((item) => ({ ...item, wanted: item.aisle !== "At home", quantity: 1, choice: 0, open: false }));
      render();
    }
    for (const [i, item] of items.entries()) {
      if (item.products) continue;
      const { products } = await api("GET", `/shop/${i}`);
      if (mine !== run) return;
      item.products = products;
      if (products.length) choose(item, 0);
      render();
    }
  });
  loading = false;
  if (mine !== run) return search();
  render();
}

const picture = (product) => {
  const frame = el("span", { className: "shot" });
  if (product?.image) {
    const img = el("img", { alt: "", loading: "lazy", decoding: "async", src: product.image });
    img.onerror = () => img.remove();
    frame.append(img);
  }
  return frame;
};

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
  const product = chosen(item);
  if (!product) {
    const state = item.products ? "Nothing suitable found on Tesco" : loading ? "Searching Tesco…" : "Not looked up yet";
    return el(
      "li",
      { className: "shop-row off" },
      picture(),
      el("div", { className: "text" }, span("main", item.need), span("detail", state)),
    );
  }
  const tick = el("input", { type: "checkbox", checked: item.wanted, "aria-label": `Buy ${product.title}` });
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
    picture(product),
    el(
      "div",
      { className: "text" },
      span("main", product.title),
      span("detail", `${item.need} · ${item.why}`),
      product.offer && span("offer", product.offer),
      el("div", { className: "shop-actions" }, change, item.quantity > 1 && span("detail", `× ${item.quantity}`)),
      item.open && el(
        "div",
        { className: "swap" },
        ...item.products.map((other, i) =>
          el(
            "button",
            {
              type: "button",
              "aria-pressed": String(i === item.choice),
              onclick: () => {
                choose(item, i);
                item.wanted = true;
                render();
              },
            },
            picture(other),
            span("name", other.title),
            span("", money(other.pay)),
          ),
        ),
        quantity(item),
        el("a", { href: product.url, target: "_blank", rel: "noopener noreferrer" }, "See it on Tesco"),
      ),
    ),
    el("div", { className: "cost" }, money(product.pay * item.quantity), product.pay < product.price && el("s", {}, money(product.price * item.quantity))),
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
  $("shop-count").textContent = `${count()} item${count() === 1 ? "" : "s"}${loading ? " so far" : ""}`;
  const saved = sum((product) => product.price - product.pay);
  $("shop-saving").textContent = saved ? `${money(saved)} saved with Clubcard` : "";
  $("shop-send").disabled = !count() || loading || Boolean(filling);
  $("shop-retry").hidden = loading || items.every((item) => item.products);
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
        picture(chosen(item)),
        span("name", `${item.quantity > 1 ? `${item.quantity} × ` : ""}${chosen(item).title}`),
        span("", money(chosen(item).pay * item.quantity)),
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
  search();
}

$("shop-send").addEventListener("click", () => {
  const names = basket().map((item) => chosen(item).title);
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
  items = [];
  run++;
  slot = null;
  say("shop-message", "");
  render();
  search();
  window.scrollTo({ top: 0 });
});
$("shop-retry").addEventListener("click", search);
