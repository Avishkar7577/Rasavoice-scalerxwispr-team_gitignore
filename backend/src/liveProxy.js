import { WebSocket } from 'ws';
import { pool, parseOrder } from './db.js';
import {
  getFullMenuPayload,
  findMenuItemFuzzy,
  getTableCart,
  saveTableCart,
  addItemToTableCart,
  removeDishFromTableCart,
  createOrderAtomic,
  updateDishStockAtomic,
  logLostDemand,
  translateTexts,
} from './services.js';
import { broadcast } from './ws.js';

// Fast in-memory snapshot cache so voice sessions open instantaneously
let cachedContext = null;
let cacheRefreshing = null;

export async function refreshLiveCache() {
  if (cacheRefreshing) return cacheRefreshing;
  cacheRefreshing = (async () => {
    try {
      const [menu, ordersRes, srRes, tablesRes, analytics] = await Promise.all([
        getFullMenuPayload(),
        pool.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 25'),
        pool.query('SELECT * FROM service_requests ORDER BY created_at DESC LIMIT 15'),
        pool.query('SELECT * FROM tables ORDER BY table_number ASC'),
        computeQuickAnalytics(),
      ]);
      cachedContext = {
        menu,
        orders: ordersRes.rows.map(parseOrder),
        serviceRequests: srRes.rows,
        tables: tablesRes.rows,
        analytics,
        updatedAt: Date.now(),
      };
      return cachedContext;
    } finally {
      cacheRefreshing = null;
    }
  })();
  return cacheRefreshing;
}

async function getFastContext() {
  if (cachedContext && Date.now() - cachedContext.updatedAt < 15000) {
    if (Date.now() - cachedContext.updatedAt > 3000) {
      refreshLiveCache().catch(() => {});
    }
    return cachedContext;
  }
  return refreshLiveCache();
}

async function getLiveCustomerTableState(tableNumber, clientSessionId = '') {
  const tn = Number(tableNumber);
  const [tableRes, cartState] = await Promise.all([
    pool.query('SELECT * FROM tables WHERE table_number = $1', [tn]),
    getTableCart(tn, clientSessionId),
  ]);
  const tbl = tableRes.rows[0];
  const activeSid = tbl?.current_session_id || null;
  const occupiedByOther = Boolean(activeSid && clientSessionId !== activeSid);

  let activeOrder = null;
  let paidAmount = 0;
  if (activeSid && !occupiedByOther) {
    const [ordRes, payRes] = await Promise.all([
      pool.query(
        `SELECT * FROM orders WHERE table_number = $1 AND session_id = $2 AND status != 'cancelled' ORDER BY created_at ASC LIMIT 1`,
        [tn, activeSid]
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0)::float AS paid FROM payments WHERE table_number = $1 AND session_id = $2 AND status = 'paid'`,
        [tn, activeSid]
      ),
    ]);
    activeOrder = ordRes.rows[0] ? parseOrder(ordRes.rows[0]) : null;
    paidAmount = Number(payRes.rows[0]?.paid || 0);
  }

  return {
    occupiedByOther,
    activeOrder,
    cartItems: cartState.items || [],
    paidAmount,
  };
}

function getRoleConfig(role, { tableNumber, lang, menu, orders, serviceRequests, liveTableState, analytics }) {
  const menuSummary = menu.items
    .map(
      (i) =>
        `• ${i.name} (HI: ${i.name_hi} | MR: ${i.name_mr}) — ₹${i.price}, ${i.is_veg ? 'Veg' : 'Non-Veg'}, Spice: ${i.spice_level}, Stock: ${i.stock} [tool_ref=${i.id}, cat=${i.category_id}]`
    )
    .join('\n');

  const groupSummary = menu.customization_groups
    .map((g) => `${g.name}: ${g.options.map((o) => `${o.label}${o.price_delta ? ` (+₹${o.price_delta})` : ''}`).join(', ')}`)
    .join(' | ');

  const langMap = {
    en: 'Indian English',
    hi: 'Hindi',
    mr: 'Marathi',
    ta: 'Tamil',
    te: 'Telugu',
    bn: 'Bengali',
    gu: 'Gujarati',
    kn: 'Kannada',
  };
  const preferredLang = langMap[lang] || 'Indian English, Hindi, or Marathi';

  const commonRules = `
LANGUAGE: Mirror whatever language the speaker uses (Marathi, Hindi, English, or Hinglish). Keep dish names natural.
BREVITY: Speak 1–2 short sentences max. Stick strictly to the task with zero rambling.
NEVER SPEAK IDS: NEVER say internal IDs, tool_ref strings, item numbers, or category codes aloud (never say "item no 4" or "dish-chai").`;

  if (role === 'customer') {
    const st = liveTableState || { occupiedByOther: false, activeOrder: null, cartItems: [], paidAmount: 0 };
    const orderedSummary = st.activeOrder
      ? {
          id: st.activeOrder.id,
          status: st.activeOrder.status,
          total: st.activeOrder.total,
          items: st.activeOrder.items.map((i) => ({
            name: i.name,
            quantity: i.quantity,
            special_instructions: i.special_instructions || '',
          })),
        }
      : null;
    const cartSummary = (st.cartItems || []).map((c) => ({
      name: c.name,
      quantity: c.quantity,
      unit_price: c.unit_price,
      special_instructions: c.special_instructions || '',
    }));

    return {
      voiceName: 'Aoede',
      systemInstruction: `You are "Rasa", the warm voice waiter of "${menu.restaurant?.name || 'Rasa & Spice Kitchen'}" serving Table ${tableNumber}. Default language: ${preferredLang}.
${commonRules}

BEHAVIOR & SESSION CONTINUITY:
- You are serving ONE continuous dining session at Table ${tableNumber}. Even if this mic was closed and reopened, NEVER forget the guest's ALREADY_ORDERED_IN_SESSION or CURRENT_CART_ITEMS shown below.
- If SESSION_LOCKED_BY_OTHER is true, politely say Table ${tableNumber} currently has another guest's unpaid session and wait until it is paid; do not add or place orders.
- If SESSION_LOCKED_BY_OTHER is false: allow the guest to keep adding as many dishes as they want throughout their meal until they pay the final bill. NEVER tell the guest to pay first before adding more items during their own active session.
- If the guest asks for more items after already ordering, add them to the cart (add_to_cart) and when they confirm, call place_order — it automatically adds into their existing active order.
- Only open the bill (open_bill) when the guest specifically asks for the bill / wants to pay.
- VISUAL RECOMMENDATIONS ON EVERY QUERY (CRITICAL): Whenever the guest asks ANY question about the menu, dishes, veg/non-veg options, spicy/mild items, starters, drinks, desserts, prices, specials, or recommendations, ALWAYS call show_recommendations with 1 to 6 matching dish_ids and a short 1-sentence reason so the matching dishes appear on screen while you answer.
- Sync the phone screen with tools:
  - Dish details -> open_dish_details
  - Any food question / menu browsing / suggestions -> show_recommendations
  - Compare -> compare_dishes
  - Category -> filter_category
  - Order/add -> verify live stock; if short, tell exact remaining count, call log_lost_demand, and offer 2 alternatives (never silently substitute!). Otherwise call add_to_cart.
  - Confirm/place order -> call place_order.
  - Water/plates/cutlery/waiter -> call request_service.
  - Order status -> call get_order_status.
  - Bill -> call open_bill.

MENU:
${menuSummary}

CUSTOMIZATIONS: ${groupSummary}
SESSION_LOCKED_BY_OTHER: ${st.occupiedByOther}
ALREADY_ORDERED_IN_SESSION: ${JSON.stringify(orderedSummary)}
CURRENT_CART_ITEMS: ${JSON.stringify(cartSummary)}`,
      tools: [
        {
          functionDeclarations: [
            {
              name: 'open_dish_details',
              description: 'Open dish detail sheet on customer screen.',
              parameters: { type: 'OBJECT', properties: { dish_id: { type: 'STRING' } }, required: ['dish_id'] },
            },
            {
              name: 'show_recommendations',
              description: 'Show recommended dishes spotlight on customer screen.',
              parameters: {
                type: 'OBJECT',
                properties: { dish_ids: { type: 'ARRAY', items: { type: 'STRING' } }, reason: { type: 'STRING' } },
                required: ['dish_ids', 'reason'],
              },
            },
            {
              name: 'compare_dishes',
              description: 'Open side-by-side comparison sheet for 2+ dishes.',
              parameters: {
                type: 'OBJECT',
                properties: { dish_ids: { type: 'ARRAY', items: { type: 'STRING' } } },
                required: ['dish_ids'],
              },
            },
            {
              name: 'filter_category',
              description: 'Filter customer menu to a category.',
              parameters: { type: 'OBJECT', properties: { category_id: { type: 'STRING' } }, required: ['category_id'] },
            },
            {
              name: 'check_dish_stock',
              description: 'Check real-time stock of a dish.',
              parameters: { type: 'OBJECT', properties: { dish_id: { type: 'STRING' } }, required: ['dish_id'] },
            },
            {
              name: 'add_to_cart',
              description: 'Add dish with customizations/instructions to customer cart.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  dish_id: { type: 'STRING' },
                  quantity: { type: 'INTEGER' },
                  customization_labels: { type: 'ARRAY', items: { type: 'STRING' } },
                  special_instructions: { type: 'STRING' },
                },
                required: ['dish_id', 'quantity'],
              },
            },
            {
              name: 'remove_from_cart',
              description: 'Remove a dish from customer cart.',
              parameters: { type: 'OBJECT', properties: { dish_id: { type: 'STRING' } }, required: ['dish_id'] },
            },
            {
              name: 'place_order',
              description: 'Confirm and send the customer cart order to the kitchen.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  items: {
                    type: 'ARRAY',
                    items: {
                      type: 'OBJECT',
                      properties: {
                        dish_id: { type: 'STRING' },
                        quantity: { type: 'INTEGER' },
                        special_instructions: { type: 'STRING' },
                      },
                      required: ['dish_id', 'quantity'],
                    },
                  },
                },
              },
            },
            {
              name: 'log_lost_demand',
              description: 'Record unfulfilled dish demand when stock is insufficient.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  dish_id: { type: 'STRING' },
                  requested_qty: { type: 'INTEGER' },
                  accepted_alternative_dish_id: { type: 'STRING' },
                },
                required: ['dish_id', 'requested_qty'],
              },
            },
            {
              name: 'get_order_status',
              description: 'Show active table order status.',
              parameters: { type: 'OBJECT', properties: {} },
            },
            {
              name: 'request_service',
              description: 'Send service request (water, plates, cutlery, napkins, waiter) to kitchen.',
              parameters: {
                type: 'OBJECT',
                properties: { type: { type: 'STRING' }, message: { type: 'STRING' } },
                required: ['type', 'message'],
              },
            },
            {
              name: 'open_bill',
              description: 'Open table billing screen.',
              parameters: { type: 'OBJECT', properties: {} },
            },
          ],
        },
      ],
    };
  }

  if (role === 'kitchen') {
    return {
      voiceName: 'Fenrir',
      systemInstruction: `You are the hands-free Kitchen Voice Assistant for "${menu.restaurant?.name || 'Rasa & Spice Kitchen'}". Preferred language: ${preferredLang}.
${commonRules}

KITCHEN RULES:
- "Only 3 Misal left / फक्त तीन मिसळ शिल्लक आहेत" -> absolute count -> update_dish_stock mode='set', quantity=3.
- "10 more Misal ready / आणखी दहा मिसळ तयार झाल्या" -> add batch -> update_dish_stock mode='add', quantity=10.
- "Misal sold out / संपली" -> update_dish_stock mode='sold_out'.
- "Table 5 ready / टेबल ५ ची ऑर्डर तयार आहे" -> update_order_status.
- "Pending orders? / काय बाकी आहे?" -> get_pending_orders.
- "What's running low?" -> get_low_stock.
- "Ask Table 4..." -> ask_customer_clarification.

MENU:
${menuSummary}
ACTIVE ORDERS: ${JSON.stringify(orders.filter((o) => o.status !== 'served' && o.status !== 'cancelled').map((o) => ({ id: o.id, table: o.table_number, status: o.status, items: o.items.map((i) => `${i.quantity}x ${i.name}`) })))}
SERVICE REQUESTS: ${JSON.stringify(serviceRequests.filter((s) => s.status !== 'completed'))}`,
      tools: [
        {
          functionDeclarations: [
            {
              name: 'get_pending_orders',
              description: 'Get all active unserved orders oldest first.',
              parameters: { type: 'OBJECT', properties: {} },
            },
            {
              name: 'get_low_stock',
              description: 'Get dishes that are sold out or running low (<=5 portions).',
              parameters: { type: 'OBJECT', properties: {} },
            },
            {
              name: 'update_dish_stock',
              description: 'Update remaining portions of a dish.',
              parameters: {
                type: 'OBJECT',
                properties: {
                  dish_query: { type: 'STRING' },
                  mode: { type: 'STRING', description: 'set | add | sold_out' },
                  quantity: { type: 'INTEGER' },
                },
                required: ['dish_query', 'mode'],
              },
            },
            {
              name: 'update_order_status',
              description: 'Update order status for a table (accepted, preparing, ready, served).',
              parameters: {
                type: 'OBJECT',
                properties: { table_number: { type: 'INTEGER' }, status: { type: 'STRING' } },
                required: ['table_number', 'status'],
              },
            },
            {
              name: 'get_table_order',
              description: 'Get active order for a table.',
              parameters: { type: 'OBJECT', properties: { table_number: { type: 'INTEGER' } }, required: ['table_number'] },
            },
            {
              name: 'ask_customer_clarification',
              description: 'Send a translated clarification question to a customer table.',
              parameters: {
                type: 'OBJECT',
                properties: { table_number: { type: 'INTEGER' }, question: { type: 'STRING' } },
                required: ['table_number', 'question'],
              },
            },
            {
              name: 'complete_service_request',
              description: 'Mark a table service request completed.',
              parameters: {
                type: 'OBJECT',
                properties: { table_number: { type: 'INTEGER' }, type: { type: 'STRING' } },
                required: ['table_number'],
              },
            },
          ],
        },
      ],
    };
  }

  return {
    voiceName: 'Kore',
    systemInstruction: `You are the Owner Voice ERP Assistant for "${menu.restaurant?.name || 'Rasa & Spice Kitchen'}". Preferred language: ${preferredLang}.
${commonRules}
Answer sales, best-sellers, stockout, and lost-demand questions with real data and switch the screen to the relevant tab.

SNAPSHOT: ${JSON.stringify(analytics)}
MENU:
${menuSummary}`,
    tools: [
      {
        functionDeclarations: [
          {
            name: 'get_business_analytics',
            description: 'Fetch live sales, top dishes, sold-out items, and lost demand.',
            parameters: { type: 'OBJECT', properties: { focus_view: { type: 'STRING' } } },
          },
          {
            name: 'update_dish_price',
            description: 'Update price of a dish.',
            parameters: {
              type: 'OBJECT',
              properties: { dish_query: { type: 'STRING' }, new_price: { type: 'NUMBER' } },
              required: ['dish_query', 'new_price'],
            },
          },
          {
            name: 'update_dish_stock',
            description: 'Update stock of a dish.',
            parameters: {
              type: 'OBJECT',
              properties: { dish_query: { type: 'STRING' }, stock: { type: 'INTEGER' } },
              required: ['dish_query', 'stock'],
            },
          },
          {
            name: 'navigate_owner_view',
            description: 'Switch owner view: overview | lost-demand | menu | tables | orders.',
            parameters: { type: 'OBJECT', properties: { view: { type: 'STRING' } }, required: ['view'] },
          },
        ],
      },
    ],
  };
}

async function computeQuickAnalytics() {
  const [ordersRes, menuRes, lostRes, tablesRes] = await Promise.all([
    pool.query('SELECT * FROM orders'),
    pool.query('SELECT * FROM menu_items'),
    pool.query('SELECT * FROM lost_demand_events'),
    pool.query('SELECT * FROM tables'),
  ]);
  const orders = ordersRes.rows.map(parseOrder);
  const totalRevenue = orders.reduce((s, o) => s + Number(o.total || 0), 0);
  const soldByDish = {};
  for (const o of orders) {
    for (const item of o.items) {
      soldByDish[item.name] = (soldByDish[item.name] || 0) + Number(item.quantity || 1);
    }
  }
  const topDishes = Object.entries(soldByDish)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, qty]) => ({ name, qty }));
  const lowOrOut = menuRes.rows.filter((m) => m.stock <= 5).map((m) => ({ name: m.name, name_mr: m.name_mr, stock: m.stock }));
  const lostRevenue = lostRes.rows.reduce((s, l) => s + Number(l.estimated_lost_revenue || 0), 0);
  const unfulfilledQty = lostRes.rows.reduce((s, l) => s + Number(l.unfulfilled_qty || 0), 0);
  const occupiedTables = tablesRes.rows.filter((t) => t.status !== 'available').length;

  return {
    total_revenue: Math.round(totalRevenue * 100) / 100,
    total_orders: orders.length,
    occupied_tables: occupiedTables,
    total_tables: tablesRes.rows.length,
    top_dishes: topDishes,
    low_or_sold_out: lowOrOut,
    lost_demand_revenue: lostRevenue,
    lost_demand_portions: unfulfilledQty,
  };
}

async function executeToolCall(fnCall, { tableNumber, lang, clientWs }) {
  const { name, args = {} } = fnCall;

  const sendUI = (action, payload) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify({ type: 'UI_ACTION', action, payload }));
    }
  };

  try {
    if (name === 'open_dish_details') {
      const dish = await findMenuItemFuzzy(args.dish_id);
      if (!dish) return { error: 'Dish not found' };
      sendUI('OPEN_DISH', { dish_id: dish.id });
      return { ok: true, dish_name: dish.name, price: dish.price, stock: dish.stock };
    }

    if (name === 'show_recommendations') {
      const resolvedIds = [];
      for (const rawId of args.dish_ids || []) {
        const d = await findMenuItemFuzzy(rawId);
        if (d && !resolvedIds.includes(d.id)) resolvedIds.push(d.id);
      }
      sendUI('SHOW_RECOMMENDATIONS', { dish_ids: resolvedIds, reason: args.reason || '' });
      return { ok: true, shown_count: resolvedIds.length };
    }

    if (name === 'compare_dishes') {
      sendUI('COMPARE_DISHES', { dish_ids: args.dish_ids || [] });
      return { ok: true };
    }

    if (name === 'filter_category') {
      sendUI('FILTER_CATEGORY', { category_id: args.category_id || 'all' });
      return { ok: true };
    }

    if (name === 'check_dish_stock') {
      const dish = await findMenuItemFuzzy(args.dish_id);
      if (!dish) return { error: 'Dish not found' };
      return { name: dish.name, available: dish.available, stock: dish.stock, price: dish.price };
    }

    if (name === 'add_to_cart') {
      const dish = await findMenuItemFuzzy(args.dish_id);
      if (!dish) return { error: 'Dish not found' };
      const qty = Math.max(1, Number(args.quantity || 1));
      if (!dish.available || dish.stock < qty) {
        return { ok: false, shortage: true, name: dish.name, requested_qty: qty, available_stock: dish.stock };
      }

      const newLine = {
        line_id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dish_id: dish.id,
        name: dish.name,
        name_hi: dish.name_hi,
        name_mr: dish.name_mr,
        image_url: dish.image_url,
        quantity: qty,
        base_price: dish.price,
        unit_price: dish.price,
        customizations: [],
        special_instructions: args.special_instructions || '',
      };

      const persistedCart = await addItemToTableCart(Number(tableNumber), clientWs.clientSessionId || '', newLine);
      clientWs.sessionCart = persistedCart;
      clientWs.latestCart = persistedCart;
      sendUI('ADD_TO_CART', {
        dish_id: dish.id,
        quantity: qty,
        customization_labels: args.customization_labels || [],
        special_instructions: args.special_instructions || '',
      });
      return {
        ok: true,
        added: dish.name,
        quantity: qty,
        current_cart: persistedCart.map((c) => `${c.quantity}x ${c.name}`),
      };
    }

    if (name === 'remove_from_cart') {
      const dish = await findMenuItemFuzzy(args.dish_id);
      const idToRemove = dish ? dish.id : args.dish_id;
      const persistedCart = await removeDishFromTableCart(Number(tableNumber), clientWs.clientSessionId || '', idToRemove);
      clientWs.sessionCart = persistedCart;
      clientWs.latestCart = persistedCart;
      sendUI('REMOVE_FROM_CART', { dish_id: idToRemove });
      return { ok: true, current_cart: persistedCart.map((c) => `${c.quantity}x ${c.name}`) };
    }

    if (name === 'place_order') {
      const cartState = await getTableCart(Number(tableNumber), clientWs.clientSessionId || '');
      if (cartState.occupied_by_other) {
        return { ok: false, occupied_by_other: true, error: `Table ${tableNumber} has another guest's unpaid session.` };
      }
      const sourceItems =
        cartState.items?.length > 0
          ? cartState.items
          : clientWs.latestCart?.length > 0
          ? clientWs.latestCart
          : Array.isArray(args.items) && args.items.length > 0
          ? args.items
          : clientWs.sessionCart || [];

      const resolvedItems = [];
      for (const it of sourceItems) {
        const dish = await findMenuItemFuzzy(it.dish_id || it.dish);
        if (dish) {
          resolvedItems.push({
            dish_id: dish.id,
            quantity: Number(it.quantity || 1),
            customizations: it.customizations || [],
            special_instructions: it.special_instructions || it.notes || '',
          });
        }
      }
      const order = await createOrderAtomic({
        table_number: Number(tableNumber),
        client_session_id: clientWs.clientSessionId || '',
        customer_lang: lang || 'en',
        items: resolvedItems,
      });
      if (!clientWs.clientSessionId && order.session_id) {
        clientWs.clientSessionId = order.session_id;
      }
      clientWs.sessionCart = [];
      clientWs.latestCart = [];
      refreshLiveCache().catch(() => {});
      sendUI('ORDER_PLACED', { order });
      return {
        ok: true,
        merged_into_existing: Boolean(order.merged),
        total: order.total,
        status: order.status,
        ordered_items: order.items.map((i) => `${i.quantity}x ${i.name}`),
      };
    }

    if (name === 'log_lost_demand') {
      const dish = await findMenuItemFuzzy(args.dish_id);
      if (!dish) return { error: 'Dish not found' };
      const alt = args.accepted_alternative_dish_id ? await findMenuItemFuzzy(args.accepted_alternative_dish_id) : null;
      await logLostDemand({
        dish_id: dish.id,
        dish_name: dish.name,
        table_number: Number(tableNumber || 0),
        requested_qty: Number(args.requested_qty || 1),
        available_qty: dish.stock,
        price: dish.price,
        accepted_alternative_dish_id: alt?.id || null,
        accepted_alternative_dish_name: alt?.name || null,
      });
      refreshLiveCache().catch(() => {});
      return { ok: true };
    }

    if (name === 'get_order_status') {
      const tRes = await pool.query('SELECT current_session_id FROM tables WHERE table_number = $1', [Number(tableNumber)]);
      const sid = tRes.rows[0]?.current_session_id;
      const parsed = sid
        ? (
            await pool.query(
              `SELECT * FROM orders WHERE table_number = $1 AND session_id = $2 AND status != 'cancelled' ORDER BY created_at DESC LIMIT 5`,
              [Number(tableNumber), sid]
            )
          ).rows.map(parseOrder)
        : [];
      sendUI('SHOW_ORDER_STATUS', { orders: parsed });
      return {
        ok: true,
        orders: parsed.map((o) => ({ status: o.status, total: o.total, items: o.items.map((i) => `${i.quantity}x ${i.name}`) })),
      };
    }

    if (name === 'request_service') {
      const id = `SR-${Date.now()}`;
      const trans = await translateTexts(args.message || args.type);
      const { rows } = await pool.query(
        `INSERT INTO service_requests (id, table_number, type, message, message_mr, message_hi, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING *`,
        [id, Number(tableNumber), args.type || 'waiter', trans.en, trans.mr, trans.hi]
      );
      broadcast('SERVICE_REQUEST_CREATED', rows[0]);
      sendUI('SERVICE_REQUESTED', { request: rows[0] });
      refreshLiveCache().catch(() => {});
      return { ok: true };
    }

    if (name === 'open_bill') {
      sendUI('OPEN_BILL', { table_number: Number(tableNumber) });
      const tRes = await pool.query('SELECT current_session_id FROM tables WHERE table_number = $1', [Number(tableNumber)]);
      const sid = tRes.rows[0]?.current_session_id;
      if (!sid) return { ok: true, has_bill: false };
      const ordRes = await pool.query(
        `SELECT status, total FROM orders WHERE table_number = $1 AND session_id = $2 AND status != 'cancelled'`,
        [Number(tableNumber), sid]
      );
      const allServed = ordRes.rows.length > 0 && ordRes.rows.every((o) => o.status === 'served');
      return {
        ok: true,
        has_bill: ordRes.rows.length > 0,
        all_served: allServed,
        order_status: ordRes.rows[0]?.status || 'none',
        message: allServed
          ? 'Bill is ready to pay via PhonePe or at the counter.'
          : 'Your order is still being prepared in the kitchen. Payment opens once all items are served.',
      };
    }

    // Kitchen tools
    if (name === 'get_pending_orders') {
      const { rows } = await pool.query(
        `SELECT * FROM orders WHERE status NOT IN ('served', 'cancelled') ORDER BY created_at ASC LIMIT 20`
      );
      const parsed = rows.map(parseOrder);
      return {
        ok: true,
        count: parsed.length,
        orders: parsed.map((o) => ({
          table: o.table_number,
          status: o.status,
          items: o.items.map((i) => `${i.quantity}x ${i.name}${i.special_instructions ? ` (${i.special_instructions})` : ''}`),
        })),
      };
    }

    if (name === 'get_low_stock') {
      const { rows } = await pool.query(`SELECT name, name_mr, stock FROM menu_items WHERE stock <= 5 ORDER BY stock ASC`);
      sendUI('KITCHEN_TAB', { tab: 'stock' });
      return { ok: true, low_stock: rows };
    }

    if (name === 'update_dish_stock') {
      const dish = await findMenuItemFuzzy(args.dish_query);
      if (!dish) return { error: `Dish not found: ${args.dish_query}` };
      const updated = await updateDishStockAtomic({
        dish_id: dish.id,
        mode: args.mode || 'set',
        quantity: args.quantity ?? args.stock ?? 0,
      });
      refreshLiveCache().catch(() => {});
      sendUI('HIGHLIGHT_DISH', { dish_id: updated.id });
      return { ok: true, dish_name: updated.name, new_stock: updated.stock };
    }

    if (name === 'update_order_status') {
      const { rows } = await pool.query(
        `SELECT * FROM orders WHERE table_number = $1 AND status NOT IN ('served', 'cancelled') ORDER BY created_at DESC LIMIT 1`,
        [Number(args.table_number)]
      );
      if (rows.length === 0) return { error: `No active order for Table ${args.table_number}` };
      const upd = await pool.query(`UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`, [
        args.status,
        rows[0].id,
      ]);
      const parsed = parseOrder(upd.rows[0]);
      broadcast('ORDER_STATUS_UPDATED', parsed);
      refreshLiveCache().catch(() => {});
      sendUI('HIGHLIGHT_ORDER', { order_id: parsed.id });
      return { ok: true, table_number: parsed.table_number, status: parsed.status };
    }

    if (name === 'get_table_order') {
      const { rows } = await pool.query(`SELECT * FROM orders WHERE table_number = $1 ORDER BY created_at DESC LIMIT 3`, [
        Number(args.table_number),
      ]);
      const parsed = rows.map(parseOrder);
      if (parsed[0]) sendUI('HIGHLIGHT_ORDER', { order_id: parsed[0].id });
      return { ok: true, orders: parsed.map((o) => ({ status: o.status, items: o.items.map((i) => `${i.quantity}x ${i.name}`) })) };
    }

    if (name === 'ask_customer_clarification') {
      const { rows: orderRows } = await pool.query(
        `SELECT * FROM orders WHERE table_number = $1 ORDER BY created_at DESC LIMIT 1`,
        [Number(args.table_number)]
      );
      const orderId = orderRows[0]?.id || 'GENERAL';
      const trans = await translateTexts(args.question);
      const id = `CLR-${Date.now()}`;
      const { rows } = await pool.query(
        `INSERT INTO clarifications (id, order_id, table_number, question_original, question_lang, question_en, question_hi, question_mr, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'open') RETURNING *`,
        [id, orderId, Number(args.table_number), args.question, lang || 'mr', trans.en, trans.hi, trans.mr]
      );
      broadcast('CLARIFICATION_REQUESTED', rows[0]);
      return { ok: true };
    }

    if (name === 'complete_service_request') {
      const { rows } = await pool.query(
        `UPDATE service_requests SET status = 'completed' WHERE table_number = $1 AND status != 'completed' RETURNING *`,
        [Number(args.table_number)]
      );
      for (const r of rows) broadcast('SERVICE_REQUEST_UPDATED', r);
      refreshLiveCache().catch(() => {});
      return { ok: true, completed_count: rows.length };
    }

    // Owner tools
    if (name === 'get_business_analytics') {
      const stats = await computeQuickAnalytics();
      if (args.focus_view) sendUI('OWNER_NAVIGATE', { view: args.focus_view });
      return { ok: true, analytics: stats };
    }

    if (name === 'update_dish_price') {
      const dish = await findMenuItemFuzzy(args.dish_query);
      if (!dish) return { error: `Dish not found: ${args.dish_query}` };
      const { rows } = await pool.query(`UPDATE menu_items SET price = $1, updated_at = NOW() WHERE id = $2 RETURNING *`, [
        Number(args.new_price),
        dish.id,
      ]);
      broadcast('MENU_UPDATED', rows[0]);
      refreshLiveCache().catch(() => {});
      sendUI('OWNER_NAVIGATE', { view: 'menu', highlight_dish_id: dish.id });
      return { ok: true, dish_name: dish.name, new_price: Number(args.new_price) };
    }

    if (name === 'navigate_owner_view') {
      sendUI('OWNER_NAVIGATE', { view: args.view || 'overview' });
      return { ok: true };
    }

    return { error: `Unknown tool: ${name}` };
  } catch (err) {
    return {
      error: err.message || 'Tool failed',
      occupied_by_other: err.code === 'TABLE_OCCUPIED_BY_OTHER',
      shortages: err.shortages,
      alternatives: err.alternatives,
    };
  }
}

export async function handleLiveUpgrade(clientWs, url) {
  const role = url.searchParams.get('role') || 'customer';
  const tableNumber = Number(url.searchParams.get('table') || 4);
  const lang = url.searchParams.get('lang') || (role === 'kitchen' ? 'mr' : 'en');
  const clientSessionId = url.searchParams.get('session_id') || '';
  clientWs.clientSessionId = clientSessionId;
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    clientWs.send(JSON.stringify({ type: 'LIVE_ERROR', message: 'GEMINI_API_KEY is missing in .env.' }));
    clientWs.close(1008, 'Missing GEMINI_API_KEY');
    return;
  }

  // Try fast Gemini 3.8 Live first (if configured/supported), with instant fallback to 2.5 native audio
  const primaryModel = (process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live').replace(/^models\//, '');
  const fallbackModel = 'gemini-2.5-flash-native-audio-preview-12-2025';
  const models = [primaryModel, fallbackModel].filter((m, i, a) => m && a.indexOf(m) === i);

  let geminiWs = null;
  let ready = false;
  let closed = false;

  const ctxPromise = getFastContext();
  const tableStatePromise =
    role === 'customer' ? getLiveCustomerTableState(tableNumber, clientSessionId) : Promise.resolve(null);
  let liveTableState = null;
  const endpoint = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const langMap = {
    en: 'Indian English',
    hi: 'Hindi',
    mr: 'Marathi',
    ta: 'Tamil',
    te: 'Telugu',
    bn: 'Bengali',
    gu: 'Gujarati',
    kn: 'Kannada',
  };
  const preferredLang = langMap[lang] || 'Marathi';

  const connectModel = (idx) => {
    const model = models[idx];
    geminiWs = new WebSocket(endpoint, { handshakeTimeout: 10000 });

    geminiWs.on('open', async () => {
      const [ctx, tblState] = await Promise.all([ctxPromise, tableStatePromise]);
      liveTableState = tblState;
      const config = getRoleConfig(role, {
        tableNumber,
        lang,
        menu: ctx.menu,
        orders: ctx.orders,
        serviceRequests: ctx.serviceRequests,
        liveTableState: tblState,
        analytics: ctx.analytics,
      });

      geminiWs.send(
        JSON.stringify({
          setup: {
            model: `models/${model}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: config.voiceName,
                  },
                },
              },
            },
            systemInstruction: { parts: [{ text: config.systemInstruction }] },
            tools: config.tools,
          },
        })
      );
    });

    geminiWs.on('message', async (raw) => {
      try {
        const data = JSON.parse(raw.toString());

        if (data.setupComplete) {
          ready = true;
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'LIVE_READY', role, model: `models/${model}` }));
          }
          // Resume with full session context if cart or active order already exists
          if (role === 'customer' && geminiWs.readyState === WebSocket.OPEN) {
            const ordItems = (liveTableState?.activeOrder?.items || []).map((i) => `${i.quantity} ${i.name}`).join(', ');
            const cartItems = (liveTableState?.cartItems || []).map((c) => `${c.quantity} ${c.name}`).join(', ');
            let promptText = '(The guest just tapped Start Order. Greet them warmly in 1 short sentence.)';
            if (liveTableState?.occupiedByOther) {
              promptText = `(Table ${tableNumber} is currently occupied by another guest whose bill is unpaid. Politely inform the speaker in 1 short sentence.)`;
            } else if (ordItems || cartItems) {
              promptText = `(The guest reopened voice in their ongoing Table ${tableNumber} session. Already ordered: ${ordItems || 'none'}. Currently in cart: ${cartItems || 'empty'}. Briefly welcome them back in 1 short sentence mentioning their current items/cart and ask what else to add.)`;
            }
            geminiWs.send(JSON.stringify({ realtimeInput: { text: promptText } }));
          }
          return;
        }

        if (data.toolCall?.functionCalls) {
          const responses = [];
          for (const fc of data.toolCall.functionCalls) {
            const output = await executeToolCall(fc, { role, tableNumber, lang, clientWs });
            responses.push({ id: fc.id, name: fc.name, response: { output } });
          }
          if (geminiWs.readyState === WebSocket.OPEN) {
            geminiWs.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          }
          return;
        }

        if (data.serverContent) {
          const sc = data.serverContent;
          if (sc.interrupted && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'INTERRUPTED' }));
          }
          if (sc.modelTurn?.parts) {
            for (const part of sc.modelTurn.parts) {
              if (part.inlineData?.data && clientWs.readyState === WebSocket.OPEN) {
                // Stream raw binary 24 kHz PCM16 directly for minimal latency
                clientWs.send(Buffer.from(part.inlineData.data, 'base64'), { binary: true });
              }
            }
          }
          if (sc.turnComplete && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'TURN_COMPLETE' }));
          }
        }
      } catch (err) {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: 'LIVE_ERROR', message: err.message }));
        }
      }
    });

    geminiWs.on('close', (code, reasonBuf) => {
      if (closed) return;
      const reason = reasonBuf?.toString() || '';
      if (!ready && idx + 1 < models.length) {
        console.warn(`[live] ${model} closed before ready (${code} ${reason}); falling back to ${models[idx + 1]}`);
        connectModel(idx + 1);
        return;
      }
      if (clientWs.readyState === WebSocket.OPEN) {
        if (!ready) {
          clientWs.send(JSON.stringify({ type: 'LIVE_ERROR', message: `Voice setup failed (${code}: ${reason})` }));
        }
        clientWs.send(JSON.stringify({ type: 'LIVE_CLOSED', code, reason }));
        clientWs.close();
      }
    });

    geminiWs.on('error', (err) => {
      if (!ready && idx + 1 < models.length) return;
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'LIVE_ERROR', message: `Gemini Live error: ${err.message}` }));
      }
    });
  };

  clientWs.on('message', (msg, isBinary) => {
    if (!ready || !geminiWs || geminiWs.readyState !== WebSocket.OPEN) return;
    if (isBinary) {
      const buf = Buffer.isBuffer(msg) ? msg : Buffer.from(msg);
      if (buf.length === 0 || buf.length > 64000) return;
      geminiWs.send(
        JSON.stringify({
          realtimeInput: { audio: { data: buf.toString('base64'), mimeType: 'audio/pcm;rate=16000' } },
        })
      );
      return;
    }
    try {
      const parsed = JSON.parse(msg.toString());
      if (parsed.type === 'text' && parsed.text) {
        geminiWs.send(JSON.stringify({ realtimeInput: { text: parsed.text } }));
      } else if (parsed.type === 'announce' && parsed.text) {
        geminiWs.send(
          JSON.stringify({
            realtimeInput: { text: `Speak this incoming kitchen alert aloud in ${preferredLang} briefly: ${parsed.text}` },
          })
        );
      } else if (parsed.type === 'cart_sync') {
        clientWs.latestCart = parsed.cart || [];
        if (role === 'customer') {
          saveTableCart(Number(tableNumber), clientWs.clientSessionId || '', clientWs.latestCart).catch(() => {});
        }
      }
    } catch {}
  });

  clientWs.on('close', () => {
    closed = true;
    if (geminiWs && geminiWs.readyState === WebSocket.OPEN) geminiWs.close();
  });

  connectModel(0);
}
