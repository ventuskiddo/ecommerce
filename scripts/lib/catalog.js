'use strict';

// Fully synthetic data: no real people, no real brands.

const FIRST_NAMES = [
  'Budi', 'Siti', 'Agus', 'Dewi', 'Rizky', 'Putri', 'Andi', 'Ayu', 'Eko', 'Fitri',
  'Hendra', 'Indah', 'Joko', 'Kartika', 'Lestari', 'Made', 'Nur', 'Oka', 'Rina', 'Sari',
  'Taufik', 'Wahyu', 'Yuni', 'Bayu', 'Citra', 'Dimas', 'Gita', 'Ilham', 'Maya', 'Rangga',
];

const LAST_NAMES = [
  'Santoso', 'Rahayu', 'Wijaya', 'Pratama', 'Saputra', 'Lestari', 'Hidayat', 'Kusuma',
  'Nugroho', 'Setiawan', 'Purnomo', 'Wibowo', 'Halim', 'Siregar', 'Nasution', 'Harahap',
  'Utami', 'Susanto', 'Gunawan', 'Permana', 'Hakim', 'Firmansyah', 'Ramadhan', 'Anggraini',
];

const CITIES = [
  'Jakarta', 'Surabaya', 'Bandung', 'Medan', 'Semarang', 'Makassar', 'Yogyakarta',
  'Denpasar', 'Malang', 'Sidoarjo', 'Palembang', 'Balikpapan', 'Bogor', 'Solo',
];

const PRODUCT_BASES = [
  { code: 'KAOS', name: 'Kaos Polos', price: 79000 },
  { code: 'HOODIE', name: 'Hoodie Fleece', price: 215000 },
  { code: 'JAKET', name: 'Jaket Parasut', price: 245000 },
  { code: 'CHINO', name: 'Celana Chino', price: 189000 },
  { code: 'TOTE', name: 'Tote Bag Kanvas', price: 59000 },
  { code: 'TUMBLER', name: 'Tumbler Stainless 500ml', price: 99000 },
  { code: 'SANDAL', name: 'Sandal Slide', price: 69000 },
  { code: 'TOPI', name: 'Topi Baseball', price: 49000 },
];

const COLORS = [
  { code: 'BLK', name: 'Hitam', priceStep: 0 },
  { code: 'WHT', name: 'Putih', priceStep: 0 },
  { code: 'NVY', name: 'Navy', priceStep: 1 },
  { code: 'OLV', name: 'Olive', priceStep: 2 },
];

const FLASH_PRODUCTS = [
  { sku: 'FLASH-SNK01', name: 'Sneakers Edisi Terbatas', price: 449000 },
  { sku: 'FLASH-JAM01', name: 'Jam Tangan Kolaborasi', price: 389000 },
  { sku: 'FLASH-RSL01', name: 'Tas Ransel Drop Spesial', price: 329000 },
];

const COURIERS = ['express_courier', 'standard_courier', 'same_day_courier'];

const COURIER_PREFIX = {
  express_courier: 'EXP',
  standard_courier: 'STD',
  same_day_courier: 'SDY',
};

/**
 * 300 deterministic customers: first.last.0001@example.test
 */
function buildCustomers(rng, count = 300) {
  const customers = [];
  for (let i = 1; i <= count; i += 1) {
    const first = rng.pick(FIRST_NAMES);
    const last = rng.pick(LAST_NAMES);
    customers.push({
      fullName: `${first} ${last}`,
      email: `${first}.${last}.${String(i).padStart(4, '0')}@example.test`.toLowerCase(),
      city: rng.pick(CITIES),
    });
  }
  return customers;
}

/**
 * 32 regular products (8 bases x 4 colors) + 3 flash-sale products.
 * ~20% of regular products are low stock (25-60), the rest 150-400.
 * Flash-sale products start with 6-10 units.
 */
function buildProducts(rng) {
  const products = [];
  for (const base of PRODUCT_BASES) {
    for (const color of COLORS) {
      const lowStock = rng.chance(0.2);
      products.push({
        sku: `${base.code}-${color.code}`,
        name: `${base.name} ${color.name}`,
        price: base.price + color.priceStep * 10000,
        stock: lowStock ? rng.int(25, 60) : rng.int(150, 400),
        flashSale: false,
      });
    }
  }
  for (const flash of FLASH_PRODUCTS) {
    products.push({ ...flash, stock: rng.int(6, 10), flashSale: true });
  }
  return products;
}

function trackingNo(courier, n) {
  return `${COURIER_PREFIX[courier]}${String(n).padStart(9, '0')}`;
}

module.exports = {
  FIRST_NAMES,
  LAST_NAMES,
  CITIES,
  PRODUCT_BASES,
  COLORS,
  FLASH_PRODUCTS,
  COURIERS,
  buildCustomers,
  buildProducts,
  trackingNo,
};
