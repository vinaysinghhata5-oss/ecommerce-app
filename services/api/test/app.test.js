import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { createMemoryStore } from "../src/store.js";

let server;
let base;

before(async () => {
  server = createApp(createMemoryStore(), { version: "test" }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const json = async (path, opts = {}) => {
  const res = await fetch(base + path, {
    ...opts,
    headers: { "content-type": "application/json" },
    body: opts.body && JSON.stringify(opts.body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test("health and readiness", async () => {
  assert.equal((await json("/healthz")).status, 200);
  assert.equal((await json("/readyz")).status, 200);
});

test("metrics are exposed", async () => {
  const res = await fetch(base + "/metrics");
  assert.equal(res.status, 200);
  assert.match(await res.text(), /http_request_duration_seconds/);
});

test("lists and filters products", async () => {
  const all = await json("/api/products");
  assert.equal(all.status, 200);
  assert.ok(all.body.length >= 8);
  const apparel = await json("/api/products?category=Apparel");
  assert.ok(apparel.body.every((p) => p.category === "Apparel"));
  assert.equal((await json("/api/products/nope")).status, 404);
});

test("cart: add, total, remove", async () => {
  const cartId = randomUUID();
  const add = await json(`/api/cart/${cartId}/items`, { method: "POST", body: { productId: "p-100", quantity: 2 } });
  assert.equal(add.status, 201);
  assert.equal(add.body.total, 179.98);
  const removed = await json(`/api/cart/${cartId}/items/p-100`, { method: "DELETE" });
  assert.equal(removed.body.items.length, 0);
});

test("cart: validation", async () => {
  assert.equal((await json("/api/cart/not-a-uuid")).status, 400);
  const cartId = randomUUID();
  const bad = await json(`/api/cart/${cartId}/items`, { method: "POST", body: { productId: "p-100", quantity: 0 } });
  assert.equal(bad.status, 400);
  const unknown = await json(`/api/cart/${cartId}/items`, { method: "POST", body: { productId: "x", quantity: 1 } });
  assert.equal(unknown.status, 400);
});

test("checkout creates an order and empties the cart", async () => {
  const cartId = randomUUID();
  await json(`/api/cart/${cartId}/items`, { method: "POST", body: { productId: "p-102", quantity: 3 } });
  const order = await json("/api/orders", { method: "POST", body: { cartId, email: "buyer@example.com" } });
  assert.equal(order.status, 201);
  assert.equal(order.body.total, 73.5);
  assert.equal((await json(`/api/cart/${cartId}`)).body.items.length, 0);
  assert.equal((await json(`/api/orders/${order.body.id}`)).body.status, "CONFIRMED");
});

test("checkout rejects empty cart and bad email", async () => {
  const cartId = randomUUID();
  assert.equal((await json("/api/orders", { method: "POST", body: { cartId, email: "a@b.co" } })).status, 400);
  assert.equal((await json("/api/orders", { method: "POST", body: { cartId, email: "nope" } })).status, 400);
});
