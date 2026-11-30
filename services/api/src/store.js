import { Redis } from "ioredis";

const CART_TTL_SECONDS = 7 * 24 * 3600;

// Redis-backed store (production). Carts are hashes {productId: qty} with a TTL;
// orders are JSON strings.
export function createRedisStore(url) {
  const redis = new Redis(url, { maxRetriesPerRequest: 2, enableOfflineQueue: false, lazyConnect: false });
  redis.on("error", (err) => console.error(JSON.stringify({ level: "error", msg: "redis error", err: err.message })));

  return {
    async ping() {
      return (await redis.ping()) === "PONG";
    },
    async getCart(cartId) {
      const raw = await redis.hgetall(`cart:${cartId}`);
      return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Number(v)]));
    },
    async setItem(cartId, productId, quantity) {
      const key = `cart:${cartId}`;
      await redis.multi().hset(key, productId, quantity).expire(key, CART_TTL_SECONDS).exec();
    },
    async removeItem(cartId, productId) {
      await redis.hdel(`cart:${cartId}`, productId);
    },
    async clearCart(cartId) {
      await redis.del(`cart:${cartId}`);
    },
    async saveOrder(order) {
      await redis.set(`order:${order.id}`, JSON.stringify(order));
    },
    async getOrder(orderId) {
      const raw = await redis.get(`order:${orderId}`);
      return raw ? JSON.parse(raw) : null;
    },
    async close() {
      await redis.quit();
    },
  };
}

// In-memory store for tests and local runs without Redis.
export function createMemoryStore() {
  const carts = new Map();
  const orders = new Map();
  return {
    async ping() {
      return true;
    },
    async getCart(cartId) {
      return { ...(carts.get(cartId) ?? {}) };
    },
    async setItem(cartId, productId, quantity) {
      carts.set(cartId, { ...(carts.get(cartId) ?? {}), [productId]: quantity });
    },
    async removeItem(cartId, productId) {
      const cart = carts.get(cartId);
      if (cart) delete cart[productId];
    },
    async clearCart(cartId) {
      carts.delete(cartId);
    },
    async saveOrder(order) {
      orders.set(order.id, order);
    },
    async getOrder(orderId) {
      return orders.get(orderId) ?? null;
    },
    async close() {},
  };
}
