import express from "express";
import { randomUUID } from "node:crypto";
import client from "prom-client";
import { products, productById } from "./products.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApp(store, { version = "dev" } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));

  // ---------- metrics (Prometheus) ----------
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
  const httpDuration = new client.Histogram({
    name: "http_request_duration_seconds",
    help: "HTTP request latency",
    labelNames: ["method", "route", "status"],
    buckets: [0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2],
    registers: [registry],
  });
  const ordersTotal = new client.Counter({ name: "orders_created_total", help: "Orders placed", registers: [registry] });

  app.use((req, res, next) => {
    const end = httpDuration.startTimer();
    res.on("finish", () => {
      const route = req.route?.path ?? "unmatched";
      end({ method: req.method, route, status: res.statusCode });
      const path = req.originalUrl.split("?")[0];
      if (path !== "/healthz" && path !== "/readyz" && path !== "/metrics") {
        console.log(JSON.stringify({ level: "info", method: req.method, path, status: res.statusCode }));
      }
    });
    next();
  });

  // ---------- probes ----------
  // Liveness: process is up. Never check dependencies here, or a Redis blip restarts every pod.
  app.get("/healthz", (_req, res) => res.json({ status: "ok" }));
  // Readiness: can we serve traffic? Failing pulls the pod out of the ALB target group.
  app.get("/readyz", async (_req, res) => {
    try {
      if (await store.ping()) return res.json({ status: "ready" });
    } catch {
      /* fall through */
    }
    res.status(503).json({ status: "not ready" });
  });
  app.get("/metrics", async (_req, res) => {
    res.set("Content-Type", registry.contentType);
    res.end(await registry.metrics());
  });

  const api = express.Router();

  api.get("/version", (_req, res) => res.json({ version }));

  api.get("/products", (req, res) => {
    const { category } = req.query;
    res.json(category ? products.filter((p) => p.category === category) : products);
  });

  api.get("/products/:id", (req, res) => {
    const product = productById.get(req.params.id);
    if (!product) return res.status(404).json({ error: "product not found" });
    res.json(product);
  });

  const validCart = (req, res, next) => {
    if (!UUID.test(req.params.cartId)) return res.status(400).json({ error: "cartId must be a UUID" });
    next();
  };

  const cartView = async (cartId) => {
    const raw = await store.getCart(cartId);
    const items = Object.entries(raw)
      .filter(([pid]) => productById.has(pid))
      .map(([pid, quantity]) => {
        const p = productById.get(pid);
        return { productId: pid, name: p.name, price: p.price, image: p.image, quantity, lineTotal: round(p.price * quantity) };
      });
    return { cartId, items, total: round(items.reduce((s, i) => s + i.lineTotal, 0)) };
  };

  api.get("/cart/:cartId", validCart, async (req, res) => res.json(await cartView(req.params.cartId)));

  api.post("/cart/:cartId/items", validCart, async (req, res) => {
    const { productId, quantity } = req.body ?? {};
    const product = productById.get(productId);
    if (!product) return res.status(400).json({ error: "unknown productId" });
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return res.status(400).json({ error: "quantity must be an integer 1-99" });
    }
    if (quantity > product.stock) return res.status(409).json({ error: "not enough stock" });
    await store.setItem(req.params.cartId, productId, quantity);
    res.status(201).json(await cartView(req.params.cartId));
  });

  api.delete("/cart/:cartId/items/:productId", validCart, async (req, res) => {
    await store.removeItem(req.params.cartId, req.params.productId);
    res.json(await cartView(req.params.cartId));
  });

  api.post("/orders", async (req, res) => {
    const { cartId, email } = req.body ?? {};
    if (!UUID.test(cartId ?? "")) return res.status(400).json({ error: "cartId must be a UUID" });
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "valid email required" });
    }
    const cart = await cartView(cartId);
    if (cart.items.length === 0) return res.status(400).json({ error: "cart is empty" });

    const order = {
      id: randomUUID(),
      email,
      items: cart.items,
      total: cart.total,
      status: "CONFIRMED",
      createdAt: new Date().toISOString(),
    };
    await store.saveOrder(order);
    await store.clearCart(cartId);
    ordersTotal.inc();
    res.status(201).json(order);
  });

  api.get("/orders/:id", async (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(400).json({ error: "invalid order id" });
    const order = await store.getOrder(req.params.id);
    if (!order) return res.status(404).json({ error: "order not found" });
    res.json(order);
  });

  app.use("/api", api);

  app.use((_req, res) => res.status(404).json({ error: "not found" }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "invalid JSON" });
    console.error(JSON.stringify({ level: "error", msg: err.message }));
    res.status(500).json({ error: "internal error" });
  });

  return app;
}

const round = (n) => Math.round(n * 100) / 100;
