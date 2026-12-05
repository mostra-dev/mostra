// A two-step checkout with mock data, routed by the address's fragment (#/ and #/done), so it
// moves between its pages anywhere, opened from disk too.
const app = document.getElementById("app");
const items = [
  { name: "Sourdough loaf", price: 6.5 },
  { name: "Oat milk, 2 l", price: 3.9 },
  { name: "Blood oranges, 1 kg", price: 4.2 },
];
const euros = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const total = items.reduce((sum, item) => sum + item.price, 0);

function element(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function row(label, value, className = "row") {
  return element("div", { className }, element("span", {}, label), element("span", {}, value));
}

function steps(current) {
  const step = (label, index) =>
    index === current ? element("b", {}, label) : element("span", {}, label);
  return element(
    "div",
    { className: "steps" },
    step("1 Basket", 0),
    element("span", {}, "›"),
    step("2 Done", 1),
  );
}

function checkout() {
  const basket = element(
    "section",
    { className: "card", ariaLabel: "Your basket" },
    ...items.map((item) => row(item.name, euros.format(item.price))),
    row("Total", euros.format(total), "row total"),
  );
  const address = element("input", {
    name: "address",
    autocomplete: "street-address",
    value: "Keizersgracht 123, Amsterdam",
  });
  const form = element(
    "form",
    { className: "card" },
    element("label", {}, "Delivery address", address),
    element("button", { type: "submit" }, `Pay ${euros.format(total)}`),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    location.hash = "#/done";
  });
  app.replaceChildren(steps(0), element("h1", {}, "Check out"), basket, form);
}

function done() {
  app.replaceChildren(
    steps(1),
    element(
      "section",
      { className: "card done" },
      element("h1", {}, "Order placed"),
      element("p", {}, "Arriving tomorrow between 8 and 10."),
      element("a", { href: "#/" }, "Start again"),
    ),
  );
}

function route() {
  (location.hash === "#/done" ? done : checkout)();
}
addEventListener("hashchange", route);
route();
