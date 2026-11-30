// Static catalogue. In a real system this is its own service + database.
export const products = [
  { id: "p-100", name: "Trail Running Shoes", price: 89.99, category: "Footwear", image: "👟", stock: 42 },
  { id: "p-101", name: "Waterproof Jacket", price: 129.0, category: "Apparel", image: "🧥", stock: 18 },
  { id: "p-102", name: "Insulated Bottle 750ml", price: 24.5, category: "Accessories", image: "🧴", stock: 120 },
  { id: "p-103", name: "Hiking Backpack 30L", price: 74.95, category: "Bags", image: "🎒", stock: 35 },
  { id: "p-104", name: "Merino Wool Socks", price: 16.0, category: "Apparel", image: "🧦", stock: 200 },
  { id: "p-105", name: "Headlamp 400lm", price: 39.99, category: "Accessories", image: "🔦", stock: 60 },
  { id: "p-106", name: "Camping Mug", price: 12.75, category: "Accessories", image: "☕", stock: 90 },
  { id: "p-107", name: "Sun Hat", price: 22.0, category: "Apparel", image: "👒", stock: 55 },
];

export const productById = new Map(products.map((p) => [p.id, p]));
