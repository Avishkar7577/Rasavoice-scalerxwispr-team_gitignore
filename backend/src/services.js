import { GoogleGenAI } from '@google/genai';
import { pool, withTransaction, parseMenuItem, parseCustomizationGroup, parseOrder } from './db.js';
import { broadcast } from './ws.js';

function getGenAI() {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  return new GoogleGenAI({ apiKey: key });
}

export async function translateTexts(text, targetLangs = ['en', 'hi', 'mr']) {
  const clean = (text || '').trim();
  if (!clean) return { en: '', hi: '', mr: '' };

  const ai = getGenAI();
  if (!ai) {
    return { en: clean, hi: clean, mr: clean };
  }

  try {
    const model = process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash';
    const resp = await ai.models.generateContent({
      model,
      contents: `Translate the following Indian restaurant kitchen/customer message naturally into English (en), Hindi (hi), and Marathi (mr). Return ONLY valid JSON with keys "en", "hi", "mr". Keep dish names and numbers natural.\n\nMessage: ${JSON.stringify(clean)}`,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = JSON.parse(resp.text || '{}');
    return {
      en: parsed.en || clean,
      hi: parsed.hi || clean,
      mr: parsed.mr || clean,
    };
  } catch {
    return { en: clean, hi: clean, mr: clean };
  }
}

export async function getFullMenuPayload() {
  const [profileRes, catRes, itemRes, groupRes] = await Promise.all([
    pool.query('SELECT * FROM restaurant_profile WHERE id = 1'),
    pool.query('SELECT * FROM menu_categories ORDER BY sort_order ASC'),
    pool.query('SELECT * FROM menu_items ORDER BY is_popular DESC, name ASC'),
    pool.query('SELECT * FROM customization_groups ORDER BY name ASC'),
  ]);

  return {
    restaurant: profileRes.rows[0] || null,
    categories: catRes.rows,
    items: itemRes.rows.map(parseMenuItem),
    customization_groups: groupRes.rows.map(parseCustomizationGroup),
  };
}

export async function findMenuItemFuzzy(queryText) {
  const q = (queryText || '').trim().toLowerCase();
  if (!q) return null;
  const { rows } = await pool.query('SELECT * FROM menu_items');
  const items = rows.map(parseMenuItem);

  let exact = items.find(
    (d) =>
      d.id.toLowerCase() === q ||
      d.name.toLowerCase() === q ||
      d.name_hi.toLowerCase() === q ||
      d.name_mr.toLowerCase() === q ||
      d.synonyms.some((s) => s.toLowerCase() === q)
  );
  if (exact) return exact;

  return (
    items.find(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        q.includes(d.name.toLowerCase()) ||
        d.name_hi.toLowerCase().includes(q) ||
        d.name_mr.toLowerCase().includes(q) ||
        d.synonyms.some((s) => q.includes(s.toLowerCase()) || s.toLowerCase().includes(q))
    ) || null
  );
}

/**
 * Atomic PostgreSQL order creation with row-level FOR UPDATE locking.
 * Prevents two tables from buying the same remaining portion!
 */
function makeCustomKey(line) {
  const customs = Array.isArray(line.customizations) ? line.customizations : [];
  return (
    line.dish_id +
    '::' +
    customs
      .map((c) => c.label || c.id || '')
      .sort()
      .join('|') +
    '::' +
    (line.special_instructions || '').trim().toLowerCase()
  );
}

function mergeLineLists(existing = [], incoming = []) {
  const out = existing.map((l) => ({ ...l }));
  for (const line of incoming) {
    const k = makeCustomKey(line);
    const idx = out.findIndex((o) => makeCustomKey(o) === k);
    if (idx >= 0) {
      out[idx] = { ...out[idx], quantity: Number(out[idx].quantity || 1) + Number(line.quantity || 1) };
    } else {
      out.push({ ...line });
    }
  }
  return out;
}

export async function getTableCart(table_number, client_session_id = '') {
  const tn = Number(table_number);
  const [tableRes, cartRes] = await Promise.all([
    pool.query('SELECT * FROM tables WHERE table_number = $1', [tn]),
    pool.query('SELECT * FROM table_carts WHERE table_number = $1', [tn]),
  ]);
  const table = tableRes.rows[0];
  const row = cartRes.rows[0];
  const activeSid = table?.current_session_id || null;
  const occupiedByOther = Boolean(activeSid && client_session_id !== activeSid);

  if (occupiedByOther) {
    return { items: [], session_id: activeSid, table_status: table?.status || 'occupied', occupied_by_other: true };
  }

  let items = [];
  if (row) {
    const cartSid = row.session_id || '';
    const matches = activeSid ? cartSid === activeSid : !client_session_id || !cartSid || cartSid === client_session_id;
    if (matches) {
      items = Array.isArray(row.items_json) ? row.items_json : JSON.parse(row.items_json || '[]');
    }
  }
  return {
    items,
    session_id: activeSid || row?.session_id || client_session_id || null,
    table_status: table?.status || 'available',
    occupied_by_other: false,
  };
}

export async function saveTableCart(table_number, client_session_id = '', items = []) {
  const tn = Number(table_number);
  const tableRes = await pool.query('SELECT status, current_session_id FROM tables WHERE table_number = $1', [tn]);
  const activeSid = tableRes.rows[0]?.current_session_id || null;
  if (activeSid && client_session_id !== activeSid) {
    const err = new Error(`Table ${tn} has another active dining session waiting for payment.`);
    err.status = 409;
    err.code = 'TABLE_OCCUPIED_BY_OTHER';
    throw err;
  }
  const sid = activeSid || client_session_id || '';
  const cleanItems = Array.isArray(items) ? items : [];
  await pool.query(
    `INSERT INTO table_carts (table_number, session_id, items_json, updated_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (table_number) DO UPDATE SET
       session_id = EXCLUDED.session_id,
       items_json = EXCLUDED.items_json,
       updated_at = NOW()`,
    [tn, sid, JSON.stringify(cleanItems)]
  );
  broadcast('CART_UPDATED', { table_number: tn, session_id: sid, items: cleanItems });
  return cleanItems;
}

export async function addItemToTableCart(table_number, client_session_id = '', itemLine) {
  const cur = await getTableCart(table_number, client_session_id);
  if (cur.occupied_by_other) {
    const err = new Error(`Table ${table_number} has another active dining session waiting for payment.`);
    err.status = 409;
    err.code = 'TABLE_OCCUPIED_BY_OTHER';
    throw err;
  }
  const next = mergeLineLists(cur.items, [itemLine]);
  return saveTableCart(table_number, client_session_id || cur.session_id || '', next);
}

export async function removeDishFromTableCart(table_number, client_session_id = '', dish_id) {
  const cur = await getTableCart(table_number, client_session_id);
  if (cur.occupied_by_other) return cur.items;
  const next = cur.items.filter((c) => c.dish_id !== dish_id);
  return saveTableCart(table_number, client_session_id || cur.session_id || '', next);
}

export async function clearTableCart(table_number) {
  await pool.query('DELETE FROM table_carts WHERE table_number = $1', [Number(table_number)]);
}

/**
 * Atomic PostgreSQL order creation / session append with row-level FOR UPDATE locking.
 * Same session keeps adding to its single active order until bill is paid;
 * any different customer scanning an occupied table is blocked until payment settles.
 */
export async function createOrderAtomic({ table_number, client_session_id = '', customer_lang = 'en', items = [] }) {
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('Order must contain at least one item.');
    err.status = 400;
    throw err;
  }

  const profileRes = await pool.query('SELECT gst_rate FROM restaurant_profile WHERE id = 1');
  const gstRate = profileRes.rows[0]?.gst_rate ?? 0.05;

  const result = await withTransaction(async (client) => {
    let tableRes = await client.query('SELECT * FROM tables WHERE table_number = $1 FOR UPDATE', [table_number]);
    if (tableRes.rows.length === 0) {
      await client.query(
        `INSERT INTO tables (table_number, name, capacity, status, current_session_id) VALUES ($1, $2, 4, 'available', NULL)`,
        [table_number, `Table ${table_number}`]
      );
      tableRes = await client.query('SELECT * FROM tables WHERE table_number = $1 FOR UPDATE', [table_number]);
    }
    const table = tableRes.rows[0];
    const cleanClientSid = (client_session_id || '').trim();

    if ((table.status !== 'available' || table.current_session_id) && table.current_session_id !== cleanClientSid) {
      const existingOrd = table.current_session_id
        ? await client.query(
            `SELECT id, status, total FROM orders WHERE table_number = $1 AND session_id = $2 AND status != 'cancelled' ORDER BY created_at DESC LIMIT 1`,
            [table_number, table.current_session_id]
          )
        : { rows: [] };
      const ordId = existingOrd.rows[0]?.id;
      const err = new Error(
        `Table ${table_number} already has another active dining session${ordId ? ` (${ordId})` : ''} waiting for payment. Please pay the current bill to free the table first.`
      );
      err.status = 409;
      err.code = 'TABLE_OCCUPIED_BY_OTHER';
      err.existing_order = existingOrd.rows[0] || null;
      throw err;
    }

    const sessionId = table.current_session_id || cleanClientSid || `sess-t${table_number}-${Date.now()}`;
    await client.query(`UPDATE tables SET status = 'occupied', current_session_id = $1 WHERE table_number = $2`, [
      sessionId,
      table_number,
    ]);

    // Aggregate requested qty per dish_id to check stock accurately even if same dish appears twice with different customizations
    const qtyByDish = new Map();
    for (const line of items) {
      const q = Math.max(1, Number(line.quantity || 1));
      qtyByDish.set(line.dish_id, (qtyByDish.get(line.dish_id) || 0) + q);
    }

    const lockedDishes = new Map();
    const shortages = [];

    for (const [dishId, totalReqQty] of qtyByDish.entries()) {
      const dishRes = await client.query('SELECT * FROM menu_items WHERE id = $1 FOR UPDATE', [dishId]);
      if (dishRes.rows.length === 0) {
        const err = new Error(`Dish not found: ${dishId}`);
        err.status = 404;
        throw err;
      }
      const dish = parseMenuItem(dishRes.rows[0]);
      lockedDishes.set(dishId, dish);

      if (!dish.available || dish.stock < totalReqQty) {
        const unfulfilled = Math.max(0, totalReqQty - Math.max(0, dish.stock));
        shortages.push({
          dish_id: dish.id,
          dish_name: dish.name,
          dish_name_mr: dish.name_mr,
          dish_name_hi: dish.name_hi,
          requested_qty: totalReqQty,
          available_qty: Math.max(0, dish.stock),
          unfulfilled_qty: unfulfilled,
          price: dish.price,
        });
      }
    }

    if (shortages.length > 0) {
      const altRes = await client.query(
        `SELECT id, name, name_hi, name_mr, price, stock, category_id FROM menu_items WHERE available = TRUE AND stock > 0 ORDER BY is_popular DESC, stock DESC LIMIT 6`
      );
      const err = new Error('Insufficient stock for one or more dishes.');
      err.status = 409;
      err.shortages = shortages;
      err.alternatives = altRes.rows.filter((a) => !qtyByDish.has(a.id)).slice(0, 4);
      throw err;
    }

    // Deduct stock atomically
    const updatedDishes = [];
    for (const [dishId, totalReqQty] of qtyByDish.entries()) {
      const dish = lockedDishes.get(dishId);
      const newStock = dish.stock - totalReqQty;
      const avail = newStock > 0;
      const upd = await client.query(
        `UPDATE menu_items SET stock = $1, available = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
        [newStock, avail, dishId]
      );
      updatedDishes.push(parseMenuItem(upd.rows[0]));
    }

    // Build normalized order lines with bilingual instructions
    const normalizedItems = [];
    for (let idx = 0; idx < items.length; idx++) {
      const line = items[idx];
      const dish = lockedDishes.get(line.dish_id);
      const qty = Math.max(1, Number(line.quantity || 1));
      const customizations = Array.isArray(line.customizations) ? line.customizations : [];
      const deltaSum = customizations.reduce((acc, c) => acc + Number(c.price_delta || 0), 0);
      const unitPrice = Number(dish.price) + deltaSum;

      const instr = (line.special_instructions || '').trim();
      let instrTrans = { en: instr, hi: instr, mr: instr };
      if (instr) {
        instrTrans = await translateTexts(instr);
      }

      normalizedItems.push({
        line_id: line.line_id || `line-${Date.now()}-${idx}`,
        dish_id: dish.id,
        name: dish.name,
        name_hi: dish.name_hi,
        name_mr: dish.name_mr,
        image_url: dish.image_url,
        quantity: qty,
        base_price: dish.price,
        unit_price: unitPrice,
        customizations,
        special_instructions: instr,
        special_instructions_en: instrTrans.en,
        special_instructions_hi: instrTrans.hi,
        special_instructions_mr: instrTrans.mr,
      });
    }

    // Merge into existing active order for this session so there stays ONE order per session
    const existingOrderRes = await client.query(
      `SELECT * FROM orders WHERE table_number = $1 AND session_id = $2 AND status != 'cancelled' ORDER BY created_at ASC LIMIT 1 FOR UPDATE`,
      [table_number, sessionId]
    );

    let savedOrder;
    let merged = false;

    if (existingOrderRes.rows.length > 0) {
      merged = true;
      const prevOrder = parseOrder(existingOrderRes.rows[0]);
      const mergedItems = mergeLineLists(prevOrder.items, normalizedItems);
      const subtotal = Math.round(
        mergedItems.reduce((acc, l) => acc + Number(l.unit_price || 0) * Number(l.quantity || 1), 0) * 100
      ) / 100;
      const gstAmount = Math.round(subtotal * gstRate * 100) / 100;
      const total = Math.round((subtotal + gstAmount) * 100) / 100;

      const updRes = await client.query(
        `UPDATE orders
         SET items_json = $1::jsonb, subtotal = $2, gst_amount = $3, total = $4, status = 'pending', updated_at = NOW()
         WHERE id = $5 RETURNING *`,
        [JSON.stringify(mergedItems), subtotal, gstAmount, total, prevOrder.id]
      );
      savedOrder = parseOrder(updRes.rows[0]);
    } else {
      const subtotal = Math.round(
        normalizedItems.reduce((acc, l) => acc + Number(l.unit_price || 0) * Number(l.quantity || 1), 0) * 100
      ) / 100;
      const gstAmount = Math.round(subtotal * gstRate * 100) / 100;
      const total = Math.round((subtotal + gstAmount) * 100) / 100;
      const orderId = `ORD-${Math.floor(1000 + Math.random() * 9000)}-${String(Date.now()).slice(-3)}`;

      const orderRes = await client.query(
        `INSERT INTO orders (id, table_number, session_id, customer_lang, status, items_json, subtotal, gst_amount, total)
         VALUES ($1, $2, $3, $4, 'pending', $5::jsonb, $6, $7, $8) RETURNING *`,
        [orderId, table_number, sessionId, customer_lang, JSON.stringify(normalizedItems), subtotal, gstAmount, total]
      );
      savedOrder = parseOrder(orderRes.rows[0]);
    }

    await client.query('DELETE FROM table_carts WHERE table_number = $1', [table_number]);

    return { order: savedOrder, updatedDishes, table_number, merged, newly_added_items: normalizedItems };
  });

  // Broadcast real-time events
  for (const dish of result.updatedDishes) {
    broadcast('STOCK_UPDATED', dish);
  }
  broadcast('CART_UPDATED', { table_number: result.table_number, items: [] });
  if (result.merged) {
    broadcast('ORDER_UPDATED', { ...result.order, newly_added_items: result.newly_added_items });
  } else {
    broadcast('ORDER_CREATED', result.order);
  }
  broadcast('TABLE_UPDATED', { table_number: result.table_number });

  return { ...result.order, merged: result.merged, newly_added_items: result.newly_added_items };
}

export async function logLostDemand({
  dish_id,
  dish_name,
  table_number = 0,
  requested_qty,
  available_qty,
  price = 0,
  accepted_alternative_dish_id = null,
  accepted_alternative_dish_name = null,
}) {
  const unfulfilled = Math.max(1, requested_qty - Math.max(0, available_qty));
  const reason = available_qty <= 0 ? 'sold_out' : 'insufficient_stock';
  const id = `LD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const estRevenue = unfulfilled * Number(price || 0);

  const { rows } = await pool.query(
    `INSERT INTO lost_demand_events (
      id, dish_id, dish_name, table_number, requested_qty, available_qty, unfulfilled_qty,
      reason, accepted_alternative_dish_id, accepted_alternative_dish_name, estimated_lost_revenue
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [
      id,
      dish_id,
      dish_name,
      table_number,
      requested_qty,
      Math.max(0, available_qty),
      unfulfilled,
      reason,
      accepted_alternative_dish_id,
      accepted_alternative_dish_name,
      estRevenue,
    ]
  );

  broadcast('LOST_DEMAND_LOGGED', rows[0]);
  return rows[0];
}

export async function updateDishStockAtomic({ dish_id, mode = 'set', quantity }) {
  const res = await withTransaction(async (client) => {
    const cur = await client.query('SELECT * FROM menu_items WHERE id = $1 FOR UPDATE', [dish_id]);
    if (cur.rows.length === 0) {
      const err = new Error('Dish not found');
      err.status = 404;
      throw err;
    }
    const existing = cur.rows[0];
    let nextStock = Number(existing.stock);
    if (mode === 'set') nextStock = Math.max(0, Number(quantity));
    else if (mode === 'add') nextStock = Math.max(0, nextStock + Number(quantity));
    else if (mode === 'sold_out') nextStock = 0;

    const available = nextStock > 0;
    const upd = await client.query(
      `UPDATE menu_items SET stock = $1, available = $2, updated_at = NOW() WHERE id = $3 RETURNING *`,
      [nextStock, available, dish_id]
    );
    return parseMenuItem(upd.rows[0]);
  });

  broadcast('STOCK_UPDATED', res);
  return res;
}

