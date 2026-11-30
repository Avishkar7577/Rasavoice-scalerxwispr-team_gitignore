import pg from 'pg';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

const { Pool } = pg;

const connectionString =
  process.env.DATABASE_URL?.trim() || 'postgresql://postgres:postgres@localhost:5432/rasavoice';

const isLocal =
  connectionString.includes('localhost') ||
  connectionString.includes('127.0.0.1') ||
  connectionString.includes('@postgres:');
const useSsl =
  process.env.DATABASE_SSL === 'true' ||
  (process.env.DATABASE_SSL !== 'false' && !isLocal);

export const pool = new Pool({
  connectionString,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 8,
  idleTimeoutMillis: 15000,
  connectionTimeoutMillis: 20000,
  keepAlive: true,
});

pool.on('error', (err) => {
  console.warn('[PG Pool Idle Warning]', err.message);
});

export async function query(text, params = []) {
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS restaurant_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      gst_rate DOUBLE PRECISION NOT NULL DEFAULT 0.05,
      upi_id TEXT NOT NULL,
      primary_color TEXT NOT NULL DEFAULT '#C2410C',
      default_kitchen_lang TEXT NOT NULL DEFAULT 'mr'
    );

    CREATE TABLE IF NOT EXISTS menu_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      name_mr TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS customization_groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      name_mr TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'single',
      required BOOLEAN NOT NULL DEFAULT FALSE,
      options_json JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      category_id TEXT NOT NULL,
      name TEXT NOT NULL,
      name_hi TEXT NOT NULL DEFAULT '',
      name_mr TEXT NOT NULL DEFAULT '',
      synonyms_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      description TEXT NOT NULL DEFAULT '',
      price DOUBLE PRECISION NOT NULL,
      stock INTEGER NOT NULL DEFAULT 20,
      is_veg BOOLEAN NOT NULL DEFAULT TRUE,
      is_popular BOOLEAN NOT NULL DEFAULT FALSE,
      spice_level TEXT NOT NULL DEFAULT 'medium',
      portion_size TEXT NOT NULL DEFAULT '1 Serving',
      prep_time_mins INTEGER NOT NULL DEFAULT 12,
      image_url TEXT NOT NULL DEFAULT '',
      attributes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      customization_group_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      available BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tables (
      id SERIAL PRIMARY KEY,
      table_number INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 4,
      status TEXT NOT NULL DEFAULT 'available',
      current_session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS table_carts (
      table_number INTEGER PRIMARY KEY,
      session_id TEXT NOT NULL DEFAULT '',
      items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      table_number INTEGER NOT NULL,
      session_id TEXT NOT NULL,
      customer_lang TEXT NOT NULL DEFAULT 'en',
      status TEXT NOT NULL DEFAULT 'pending',
      items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      subtotal DOUBLE PRECISION NOT NULL,
      gst_amount DOUBLE PRECISION NOT NULL,
      total DOUBLE PRECISION NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS clarifications (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      table_number INTEGER NOT NULL,
      question_original TEXT NOT NULL,
      question_lang TEXT NOT NULL,
      question_en TEXT NOT NULL,
      question_hi TEXT NOT NULL,
      question_mr TEXT NOT NULL,
      reply_original TEXT DEFAULT '',
      reply_lang TEXT DEFAULT '',
      reply_en TEXT DEFAULT '',
      reply_hi TEXT DEFAULT '',
      reply_mr TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS service_requests (
      id TEXT PRIMARY KEY,
      table_number INTEGER NOT NULL,
      type TEXT NOT NULL,
      message TEXT NOT NULL,
      message_mr TEXT NOT NULL DEFAULT '',
      message_hi TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      table_number INTEGER NOT NULL,
      session_id TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      method TEXT NOT NULL DEFAULT 'phonepe',
      split_mode TEXT NOT NULL DEFAULT 'full',
      payer_label TEXT NOT NULL DEFAULT 'Table Guest',
      items_covered_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'paid',
      merchant_order_id TEXT NOT NULL DEFAULT '',
      gateway_order_id TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE payments ADD COLUMN IF NOT EXISTS merchant_order_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway_order_id TEXT NOT NULL DEFAULT '';

    CREATE TABLE IF NOT EXISTS lost_demand_events (
      id TEXT PRIMARY KEY,
      dish_id TEXT NOT NULL,
      dish_name TEXT NOT NULL,
      table_number INTEGER NOT NULL,
      requested_qty INTEGER NOT NULL,
      available_qty INTEGER NOT NULL,
      unfulfilled_qty INTEGER NOT NULL,
      reason TEXT NOT NULL,
      accepted_alternative_dish_id TEXT,
      accepted_alternative_dish_name TEXT,
      estimated_lost_revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

export function parseMenuItem(row) {
  if (!row) return null;
  return {
    ...row,
    is_veg: Boolean(row.is_veg),
    is_popular: Boolean(row.is_popular),
    available: Boolean(row.available),
    synonyms: Array.isArray(row.synonyms_json) ? row.synonyms_json : JSON.parse(row.synonyms_json || '[]'),
    attributes: typeof row.attributes_json === 'object' && row.attributes_json !== null ? row.attributes_json : JSON.parse(row.attributes_json || '{}'),
    customization_group_ids: Array.isArray(row.customization_group_ids_json)
      ? row.customization_group_ids_json
      : JSON.parse(row.customization_group_ids_json || '[]'),
  };
}

export function parseCustomizationGroup(row) {
  if (!row) return null;
  return {
    ...row,
    required: Boolean(row.required),
    options: Array.isArray(row.options_json) ? row.options_json : JSON.parse(row.options_json || '[]'),
  };
}

export function parseOrder(row) {
  if (!row) return null;
  return {
    ...row,
    items: Array.isArray(row.items_json) ? row.items_json : JSON.parse(row.items_json || '[]'),
  };
}
