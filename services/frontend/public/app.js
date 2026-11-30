// Vanilla JS storefront. Talks to the API on the same origin (/api), routed by the ALB.
const money = (n) => `$${n.toFixed(2)}`;
const $ = (id) => document.getElementById(id);

function cartId() {
  let id = null;
  try { id = localStorage.getItem("cartId"); } catch { /* storage blocked */ }
  if (!id) {
    id = crypto.randomUUID();
    try { localStorage.setItem("cartId", id); } catch { /* ignore */ }
  }
  return id;
}

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, { headers: { "content-type": "application/json" }, ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

let products = [];
let activeCategory = "All";

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function renderFilters() {
  const cats = ["All", ...new Set(products.map((p) => p.category))];
  $("filters").replaceChildren(...cats.map((c) => {
    const b = el("button", { textContent: c, className: c === activeCategory ? "active" : "" });
    b.onclick = () => { activeCategory = c; renderFilters(); renderProducts(); };
    return b;
  }));
}

function renderProducts() {
  const list = activeCategory === "All" ? products : products.filter((p) => p.category === activeCategory);
  $("products").replaceChildren(...list.map((p) => {
    const add = el("button", { textContent: "Add to cart" });
    add.onclick = () => addToCart(p.id);
    return el("article", { className: "card" }, [
      el("div", { className: "emoji", textContent: p.image }),
      el("div", { className: "cat", textContent: p.category }),
      el("strong", { textContent: p.name }),
      el("div", { className: "price", textContent: money(p.price) }),
      add,
    ]);
  }));
}

function renderCart(cart) {
  $("cart-count").textContent = cart.items.reduce((n, i) => n + i.quantity, 0);
  $("cart-total").textContent = money(cart.total);
  $("cart-items").replaceChildren(...cart.items.map((i) => {
    const rm = el("button", { textContent: "Remove", ariaLabel: `Remove ${i.name}` });
    rm.onclick = async () => renderCart(await api(`/cart/${cartId()}/items/${i.productId}`, { method: "DELETE" }));
    return el("li", {}, [el("span", { textContent: `${i.image} ${i.name} × ${i.quantity}` }), el("span", { textContent: money(i.lineTotal) }), rm]);
  }));
}

async function addToCart(productId) {
  const current = await api(`/cart/${cartId()}`);
  const qty = (current.items.find((i) => i.productId === productId)?.quantity ?? 0) + 1;
  try {
    renderCart(await api(`/cart/${cartId()}/items`, { method: "POST", body: JSON.stringify({ productId, quantity: qty }) }));
    $("message").textContent = "";
  } catch (e) {
    alert(e.message);
  }
}

$("cart-button").onclick = () => { $("cart").hidden = false; };
$("cart-close").onclick = () => { $("cart").hidden = true; };
$("checkout").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const order = await api("/orders", { method: "POST", body: JSON.stringify({ cartId: cartId(), email: $("email").value }) });
    $("message").textContent = `Order ${order.id.slice(0, 8)} confirmed · ${money(order.total)}`;
    renderCart(await api(`/cart/${cartId()}`));
  } catch (err) {
    $("message").textContent = err.message;
  }
};

(async () => {
  try {
    products = await api("/products");
    renderFilters();
    renderProducts();
    renderCart(await api(`/cart/${cartId()}`));
    $("version").textContent = (await api("/version")).version;
  } catch (e) {
    $("products").textContent = `Could not load products: ${e.message}`;
  }
})();
