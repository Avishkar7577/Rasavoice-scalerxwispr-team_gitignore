import express from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import { GoogleGenAI } from '@google/genai';
import { pool, parseMenuItem, parseOrder } from './db.js';
import {
  getFullMenuPayload,
  createOrderAtomic,
  updateDishStockAtomic,
  logLostDemand,
  translateTexts,
} from './services.js';
import { broadcast } from './ws.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export const router = express.Router();

// 1. Health & Config Check
router.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({
      ok: true,
      postgres: 'connected',
      gemini_live_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      live_model: process.env.GEMINI_LIVE_MODEL || 'models/gemini-2.5-flash-native-audio-preview-12-2025',
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// 2. Menu & Restaurant Profile
router.get('/menu', async (_req, res, next) => {
  try {
    const payload = await getFullMenuPayload();
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

router.put('/restaurant', async (req, res, next) => {
  try {
    const { name, tagline, city, cuisine, gst_rate, upi_id, primary_color, default_kitchen_lang } = req.body;
    const { rows } = await pool.query(
      `UPDATE restaurant_profile
       SET name = COALESCE($1, name),
           tagline = COALESCE($2, tagline),
           city = COALESCE($3, city),
           cuisine = COALESCE($4, cuisine),
           gst_rate = COALESCE($5, gst_rate),
           upi_id = COALESCE($6, upi_id),
           primary_color = COALESCE($7, primary_color),
           default_kitchen_lang = COALESCE($8, default_kitchen_lang)
       WHERE id = 1 RETURNING *`,
      [name, tagline, city, cuisine, gst_rate, upi_id, primary_color, default_kitchen_lang]
    );
    broadcast('MENU_UPDATED', { restaurant: rows[0] });
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/menu/categories', async (req, res, next) => {
  try {
    const { name, name_hi, name_mr, sort_order } = req.body;
    const id = `cat-${Date.now()}`;
    const { rows } = await pool.query(
      `INSERT INTO menu_categories (id, name, name_hi, name_mr, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, name, name_hi || name, name_mr || name, Number(sort_order || 99)]
    );
    broadcast('MENU_UPDATED', { category: rows[0] });
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/menu/customization-groups', async (req, res, next) => {
  try {
    const { name, name_hi, name_mr, type = 'single', required = false, options = [] } = req.body;
    const id = `cg-${Date.now()}`;
    const { rows } = await pool.query(
      `INSERT INTO customization_groups (id, name, name_hi, name_mr, type, required, options_json)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *`,
      [id, name, name_hi || name, name_mr || name, type, Boolean(required), JSON.stringify(options)]
    );
    broadcast('MENU_UPDATED', { customization_group: rows[0] });
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/menu/items', async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.name || !b.category_id || b.price === undefined) {
      return res.status(400).json({ error: 'name, category_id, and price are required.' });
    }
    const id = b.id || `dish-${Date.now()}`;
    const stock = Math.max(0, Number(b.stock ?? 20));
    const { rows } = await pool.query(
      `INSERT INTO menu_items (
        id, category_id, name, name_hi, name_mr, synonyms_json, description,
        price, stock, is_veg, is_popular, spice_level, portion_size, prep_time_mins,
        image_url, attributes_json, customization_group_ids_json, available, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18,NOW())
      RETURNING *`,
      [
        id,
        b.category_id,
        b.name,
        b.name_hi || b.name,
        b.name_mr || b.name,
        JSON.stringify(b.synonyms || []),
        b.description || '',
        Number(b.price),
        stock,
        b.is_veg !== undefined ? Boolean(b.is_veg) : true,
        Boolean(b.is_popular),
        b.spice_level || 'medium',
        b.portion_size || '1 Serving',
        Number(b.prep_time_mins || 12),
        b.image_url || '/images/pav-bhaji.jpg',
        JSON.stringify(b.attributes || {}),
        JSON.stringify(b.customization_group_ids || []),
        stock > 0,
      ]
    );
    const parsed = parseMenuItem(rows[0]);
    broadcast('MENU_UPDATED', parsed);
    res.status(201).json(parsed);
  } catch (err) {
    next(err);
  }
});

router.put('/menu/items/:id', async (req, res, next) => {
  try {
    const b = req.body;
    const stock = b.stock !== undefined ? Math.max(0, Number(b.stock)) : undefined;
    const { rows } = await pool.query(
      `UPDATE menu_items
       SET category_id = COALESCE($1, category_id),
           name = COALESCE($2, name),
           name_hi = COALESCE($3, name_hi),
           name_mr = COALESCE($4, name_mr),
           synonyms_json = COALESCE($5::jsonb, synonyms_json),
           description = COALESCE($6, description),
           price = COALESCE($7, price),
           stock = COALESCE($8, stock),
           is_veg = COALESCE($9, is_veg),
           is_popular = COALESCE($10, is_popular),
           spice_level = COALESCE($11, spice_level),
           portion_size = COALESCE($12, portion_size),
           prep_time_mins = COALESCE($13, prep_time_mins),
           image_url = COALESCE($14, image_url),
           attributes_json = COALESCE($15::jsonb, attributes_json),
           customization_group_ids_json = COALESCE($16::jsonb, customization_group_ids_json),
           available = CASE WHEN $8 IS NOT NULL THEN ($8 > 0) ELSE available END,
           updated_at = NOW()
       WHERE id = $17 RETURNING *`,
      [
        b.category_id ?? null,
        b.name ?? null,
        b.name_hi ?? null,
        b.name_mr ?? null,
        b.synonyms ? JSON.stringify(b.synonyms) : null,
        b.description ?? null,
        b.price !== undefined ? Number(b.price) : null,
        stock ?? null,
        b.is_veg !== undefined ? Boolean(b.is_veg) : null,
        b.is_popular !== undefined ? Boolean(b.is_popular) : null,
        b.spice_level ?? null,
        b.portion_size ?? null,
        b.prep_time_mins !== undefined ? Number(b.prep_time_mins) : null,
        b.image_url ?? null,
        b.attributes ? JSON.stringify(b.attributes) : null,
        b.customization_group_ids ? JSON.stringify(b.customization_group_ids) : null,
        req.params.id,
      ]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Dish not found' });
    const parsed = parseMenuItem(rows[0]);
    broadcast('MENU_UPDATED', parsed);
    res.json(parsed);
  } catch (err) {
    next(err);
  }
});

router.delete('/menu/items/:id', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM menu_items WHERE id = $1', [req.params.id]);
    broadcast('MENU_UPDATED', { deleted_id: req.params.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/menu/items/:id/stock', async (req, res, next) => {
  try {
    const { mode = 'set', quantity = 0 } = req.body;
    const updated = await updateDishStockAtomic({ dish_id: req.params.id, mode, quantity });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Paper Menu Digitization (Image or Text via Gemini)
router.post('/menu/digitize', upload.single('file'), async (req, res, next) => {
  try {
    const rawText = req.body.text || '';
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      // Clean regex fallback for pasted menu text when Gemini key isn't entered yet
      const lines = rawText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      const extracted = lines.map((line, i) => {
        const priceMatch = line.match(/(?:₹|rs\.?|inr)?\s*(\d{2,4})/i);
        const price = priceMatch ? Number(priceMatch[1]) : 120;
        const name = line.replace(/(?:₹|rs\.?|inr)?\s*\d{2,4}/gi, '').replace(/[-–:]+$/, '').trim() || `Dish ${i + 1}`;
        return {
          name,
          name_hi: name,
          name_mr: name,
          category_id: 'cat-mains',
          price,
          stock: 20,
          is_veg: !/chicken|mutton|fish|egg/i.test(name),
          spice_level: 'medium',
          description: 'Extracted from menu upload',
          attributes: { Source: 'Menu Digitizer' },
        };
      });
      return res.json({ extracted, used_gemini: false });
    }

    const ai = new GoogleGenAI({ apiKey });
    const parts = [
      {
        text: `Extract all menu dishes from this restaurant menu ${req.file ? 'image' : 'text'}.
Return ONLY a valid JSON array of objects with fields:
name (string), name_hi (string), name_mr (string), category_id (one of: cat-maha, cat-starters, cat-mains, cat-breads, cat-beverages, cat-desserts), price (number in INR), stock (default 20), is_veg (boolean), spice_level ("none"|"mild"|"medium"|"spicy"), portion_size (string), description (string), attributes (object of extra traits).
${rawText ? `\nMenu text:\n${rawText}` : ''}`,
      },
    ];
    if (req.file) {
      parts.push({
        inlineData: {
          mimeType: req.file.mimetype || 'image/jpeg',
          data: req.file.buffer.toString('base64'),
        },
      });
    }

    const resp = await ai.models.generateContent({
      model: process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash',
      contents: [{ role: 'user', parts }],
      config: { responseMimeType: 'application/json' },
    });
    const extracted = JSON.parse(resp.text || '[]');
    res.json({ extracted: Array.isArray(extracted) ? extracted : [], used_gemini: true });
  } catch (err) {
    next(err);
  }
});

// 3. Orders & Clarifications
router.get('/orders', async (req, res, next) => {
  try {
    const { table_number, status } = req.query;
    let sql = 'SELECT * FROM orders';
    const conds = [];
    const params = [];
    if (table_number) {
      params.push(Number(table_number));
      conds.push(`table_number = $${params.length}`);
    }
    if (status) {
      params.push(status);
      conds.push(`status = $${params.length}`);
    }
    if (conds.length > 0) sql += ' WHERE ' + conds.join(' AND ');
    sql += ' ORDER BY created_at DESC LIMIT 100';

    const { rows } = await pool.query(sql, params);
    res.json(rows.map(parseOrder));
  } catch (err) {
    next(err);
  }
});

router.post('/orders', async (req, res, next) => {
  try {
    const { table_number = 4, customer_lang = 'en', items = [] } = req.body;
    const order = await createOrderAtomic({ table_number: Number(table_number), customer_lang, items });
    res.status(201).json(order);
  } catch (err) {
    if (err.status === 409) {
      return res.status(409).json({
        error: err.message,
        shortages: err.shortages,
        alternatives: err.alternatives,
      });
    }
    next(err);
  }
});

router.patch('/orders/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body;
    const { rows } = await pool.query(
      `UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Order not found' });
    const parsed = parseOrder(rows[0]);
    broadcast('ORDER_STATUS_UPDATED', parsed);
    res.json(parsed);
  } catch (err) {
    next(err);
  }
});

router.get('/clarifications', async (req, res, next) => {
  try {
    const { table_number } = req.query;
    const sql = table_number
      ? 'SELECT * FROM clarifications WHERE table_number = $1 ORDER BY created_at DESC'
      : 'SELECT * FROM clarifications ORDER BY created_at DESC LIMIT 50';
    const { rows } = await pool.query(sql, table_number ? [Number(table_number)] : []);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/orders/:id/clarifications', async (req, res, next) => {
  try {
    const { question, lang = 'mr' } = req.body;
    const { rows: ordRows } = await pool.query('SELECT table_number FROM orders WHERE id = $1', [req.params.id]);
    const tableNumber = ordRows[0]?.table_number || req.body.table_number || 4;
    const trans = await translateTexts(question);
    const id = `CLR-${Date.now()}`;
    const { rows } = await pool.query(
      `INSERT INTO clarifications (id, order_id, table_number, question_original, question_lang, question_en, question_hi, question_mr, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'open') RETURNING *`,
      [id, req.params.id, tableNumber, question, lang, trans.en, trans.hi, trans.mr]
    );
    broadcast('CLARIFICATION_REQUESTED', rows[0]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.post('/clarifications/:id/reply', async (req, res, next) => {
  try {
    const { reply, lang = 'en' } = req.body;
    const trans = await translateTexts(reply);
    const { rows } = await pool.query(
      `UPDATE clarifications
       SET reply_original = $1, reply_lang = $2, reply_en = $3, reply_hi = $4, reply_mr = $5, status = 'answered'
       WHERE id = $6 RETURNING *`,
      [reply, lang, trans.en, trans.hi, trans.mr, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Clarification not found' });
    broadcast('CLARIFICATION_REPLIED', rows[0]);
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// 4. Service Requests (Water, Plates, Cutlery, Waiter, etc.)
router.get('/service-requests', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM service_requests ORDER BY created_at DESC LIMIT 50');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/service-requests', async (req, res, next) => {
  try {
    const { table_number = 4, type = 'water', message } = req.body;
    const labelMap = {
      water: 'Please bring drinking water',
      plates: 'Please bring extra plates',
      cutlery: 'Please bring cutlery / spoons',
      napkins: 'Please bring napkins',
      waiter: 'Customer requested human waiter assistance',
      bill: 'Customer requested the bill',
    };
    const msg = message || labelMap[type] || 'Customer assistance requested';
    const trans = await translateTexts(msg);
    const id = `SR-${Date.now()}`;
    const { rows } = await pool.query(
      `INSERT INTO service_requests (id, table_number, type, message, message_mr, message_hi, status)
       VALUES ($1,$2,$3,$4,$5,$6,'pending') RETURNING *`,
      [id, Number(table_number), type, trans.en, trans.mr, trans.hi]
    );
    broadcast('SERVICE_REQUEST_CREATED', rows[0]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/service-requests/:id', async (req, res, next) => {
  try {
    const { status = 'completed' } = req.body;
    const { rows } = await pool.query(
      `UPDATE service_requests SET status = $1 WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
    broadcast('SERVICE_REQUEST_UPDATED', rows[0]);
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// 5. Tables & QR Management
router.get('/tables', async (_req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT * FROM tables ORDER BY table_number ASC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post('/tables', async (req, res, next) => {
  try {
    const { table_number, name, capacity = 4, bulk_count } = req.body;
    if (bulk_count && Number(bulk_count) > 0) {
      const maxRes = await pool.query('SELECT COALESCE(MAX(table_number), 0)::int AS m FROM tables');
      let start = maxRes.rows[0].m + 1;
      const created = [];
      for (let i = 0; i < Number(bulk_count); i++) {
        const num = start + i;
        const { rows } = await pool.query(
          `INSERT INTO tables (table_number, name, capacity, status) VALUES ($1, $2, $3, 'available')
           ON CONFLICT (table_number) DO NOTHING RETURNING *`,
          [num, `Table ${num}`, Number(capacity)]
        );
        if (rows[0]) created.push(rows[0]);
      }
      broadcast('TABLE_UPDATED', { created });
      return res.status(201).json(created);
    }

    const { rows } = await pool.query(
      `INSERT INTO tables (table_number, name, capacity, status) VALUES ($1, $2, $3, 'available') RETURNING *`,
      [Number(table_number), name || `Table ${table_number}`, Number(capacity)]
    );
    broadcast('TABLE_UPDATED', rows[0]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.get('/tables/:tableNumber/qr', async (req, res, next) => {
  try {
    const baseUrl = process.env.VITE_CUSTOMER_URL || 'http://localhost:3001';
    const targetUrl = `${baseUrl}/?table=${req.params.tableNumber}`;
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#1C1917', light: '#FFFFFF' },
    });
    res.json({ table_number: Number(req.params.tableNumber), url: targetUrl, qr_data_url: dataUrl });
  } catch (err) {
    next(err);
  }
});

router.post('/tables/:tableNumber/reset', async (req, res, next) => {
  try {
    const tn = Number(req.params.tableNumber);
    const { rows } = await pool.query(
      `UPDATE tables SET status = 'available', current_session_id = NULL WHERE table_number = $1 RETURNING *`,
      [tn]
    );
    broadcast('TABLE_UPDATED', rows[0] || { table_number: tn });
    res.json(rows[0] || { ok: true });
  } catch (err) {
    next(err);
  }
});

// 6. Billing & Split Payments
router.get('/billing/:tableNumber', async (req, res, next) => {
  try {
    const tn = Number(req.params.tableNumber);
    const [tableRes, ordersRes, paymentsRes, profileRes] = await Promise.all([
      pool.query('SELECT * FROM tables WHERE table_number = $1', [tn]),
      pool.query(`SELECT * FROM orders WHERE table_number = $1 AND status != 'cancelled' ORDER BY created_at ASC`, [tn]),
      pool.query('SELECT * FROM payments WHERE table_number = $1 ORDER BY created_at DESC', [tn]),
      pool.query('SELECT * FROM restaurant_profile WHERE id = 1'),
    ]);

    const table = tableRes.rows[0];
    const allOrders = ordersRes.rows.map(parseOrder);
    // Filter to current session if active, else latest orders for table
    const sessionId = table?.current_session_id;
    const sessionOrders = sessionId ? allOrders.filter((o) => o.session_id === sessionId) : allOrders;
    const sessionPayments = sessionId
      ? paymentsRes.rows.filter((p) => p.session_id === sessionId)
      : paymentsRes.rows;

    const subtotal = sessionOrders.reduce((s, o) => s + Number(o.subtotal || 0), 0);
    const gstAmount = sessionOrders.reduce((s, o) => s + Number(o.gst_amount || 0), 0);
    const grandTotal = Math.round((subtotal + gstAmount) * 100) / 100;
    const paidAmount = sessionPayments.reduce((s, p) => s + Number(p.amount || 0), 0);
    const balanceDue = Math.max(0, Math.round((grandTotal - paidAmount) * 100) / 100);

    const upiId = profileRes.rows[0]?.upi_id || 'rasaspice@okaxis';
    const restName = profileRes.rows[0]?.name || 'Rasa & Spice Kitchen';
    const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(restName)}&am=${balanceDue}&cu=INR&tn=${encodeURIComponent(`Table ${tn} Bill`)}`;
    const upiQr = balanceDue > 0 ? await QRCode.toDataURL(upiUri, { width: 220, margin: 1 }) : null;

    res.json({
      table_number: tn,
      session_id: sessionId || `sess-t${tn}`,
      orders: sessionOrders,
      payments: sessionPayments,
      subtotal: Math.round(subtotal * 100) / 100,
      gst_amount: Math.round(gstAmount * 100) / 100,
      grand_total: grandTotal,
      paid_amount: Math.round(paidAmount * 100) / 100,
      balance_due: balanceDue,
      upi_id: upiId,
      upi_qr: upiQr,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/billing/:tableNumber/pay', async (req, res, next) => {
  try {
    const tn = Number(req.params.tableNumber);
    const { amount, method = 'upi', split_mode = 'full', payer_label = 'Guest', items_covered = [] } = req.body;
    const tableRes = await pool.query('SELECT * FROM tables WHERE table_number = $1', [tn]);
    const sessionId = tableRes.rows[0]?.current_session_id || `sess-t${tn}`;
    const payId = `PAY-${Date.now()}`;

    const { rows } = await pool.query(
      `INSERT INTO payments (id, table_number, session_id, amount, method, split_mode, payer_label, items_covered_json, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,'paid') RETURNING *`,
      [payId, tn, sessionId, Number(amount), method, split_mode, payer_label, JSON.stringify(items_covered)]
    );

    broadcast('PAYMENT_RECORDED', rows[0]);
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

// 7. Lost Demand & Owner Analytics
router.post('/lost-demand', async (req, res, next) => {
  try {
    const logged = await logLostDemand(req.body);
    res.status(201).json(logged);
  } catch (err) {
    next(err);
  }
});

router.get('/analytics', async (_req, res, next) => {
  try {
    const [ordersRes, menuRes, lostRes, tablesRes, paymentsRes] = await Promise.all([
      pool.query('SELECT * FROM orders ORDER BY created_at DESC'),
      pool.query('SELECT * FROM menu_items'),
      pool.query('SELECT * FROM lost_demand_events ORDER BY created_at DESC'),
      pool.query('SELECT * FROM tables ORDER BY table_number ASC'),
      pool.query('SELECT * FROM payments ORDER BY created_at DESC'),
    ]);

    const orders = ordersRes.rows.map(parseOrder);
    const menuItems = menuRes.rows.map(parseMenuItem);
    const lostEvents = lostRes.rows;

    const totalRevenue = orders.reduce((s, o) => s + Number(o.total || 0), 0);
    const collectedRevenue = paymentsRes.rows.reduce((s, p) => s + Number(p.amount || 0), 0);

    // Per-dish sold vs lost demand aggregation
    const dishStatsMap = new Map();
    for (const m of menuItems) {
      dishStatsMap.set(m.id, {
        dish_id: m.id,
        name: m.name,
        name_mr: m.name_mr,
        price: m.price,
        current_stock: m.stock,
        sold_qty: 0,
        sold_revenue: 0,
        lost_qty: 0,
        lost_revenue: 0,
      });
    }

    for (const o of orders) {
      for (const line of o.items) {
        const entry = dishStatsMap.get(line.dish_id) || {
          dish_id: line.dish_id,
          name: line.name,
          name_mr: line.name_mr || line.name,
          price: line.unit_price,
          current_stock: 0,
          sold_qty: 0,
          sold_revenue: 0,
          lost_qty: 0,
          lost_revenue: 0,
        };
        entry.sold_qty += Number(line.quantity || 1);
        entry.sold_revenue += Number(line.unit_price || 0) * Number(line.quantity || 1);
        dishStatsMap.set(line.dish_id, entry);
      }
    }

    for (const ld of lostEvents) {
      const entry = dishStatsMap.get(ld.dish_id);
      if (entry) {
        entry.lost_qty += Number(ld.unfulfilled_qty || 0);
        entry.lost_revenue += Number(ld.estimated_lost_revenue || 0);
      }
    }

    const dishBreakdown = Array.from(dishStatsMap.values()).sort(
      (a, b) => b.sold_qty + b.lost_qty - (a.sold_qty + a.lost_qty)
    );

    const totalLostRevenue = lostEvents.reduce((s, l) => s + Number(l.estimated_lost_revenue || 0), 0);
    const totalLostPortions = lostEvents.reduce((s, l) => s + Number(l.unfulfilled_qty || 0), 0);

    res.json({
      summary: {
        total_revenue: Math.round(totalRevenue * 100) / 100,
        collected_revenue: Math.round(collectedRevenue * 100) / 100,
        total_orders: orders.length,
        active_orders: orders.filter((o) => !['served', 'cancelled'].includes(o.status)).length,
        occupied_tables: tablesRes.rows.filter((t) => t.status !== 'available').length,
        total_tables: tablesRes.rows.length,
        lost_demand_revenue: Math.round(totalLostRevenue * 100) / 100,
        lost_demand_portions: totalLostPortions,
        low_stock_count: menuItems.filter((m) => m.stock <= 5).length,
      },
      dish_breakdown: dishBreakdown,
      lost_demand_events: lostEvents,
      recent_payments: paymentsRes.rows.slice(0, 20),
    });
  } catch (err) {
    next(err);
  }
});

