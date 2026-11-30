import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Mic,
  MicOff,
  Search,
  ShoppingBag,
  Sparkles,
  Plus,
  Minus,
  Trash2,
  X,
  Receipt,
  Bell,
  Droplets,
  Utensils,
  MessageSquareWarning,
  CheckCircle2,
  Clock,
  Flame,
  Scale,
  AlertTriangle,
  Volume2,
  QrCode,
  Home,
} from 'lucide-react';
import { useGeminiLive } from './hooks/useGeminiLive';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

const LANG_OPTIONS = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिं' },
  { code: 'mr', label: 'मरा' },
];

const SPICE_BADGE = {
  none: { label: 'No Spice', color: 'bg-stone-100 text-stone-600' },
  mild: { label: 'Mild', color: 'bg-emerald-50 text-emerald-700' },
  medium: { label: 'Medium', color: 'bg-amber-50 text-amber-700' },
  spicy: { label: 'Spicy', color: 'bg-rose-50 text-rose-700' },
};

function getInitialTable() {
  const params = new URLSearchParams(window.location.search);
  const t = Number(params.get('table'));
  return Number.isFinite(t) && t > 0 ? t : 4;
}

export default function App() {
  const [tableNumber, setTableNumber] = useState(getInitialTable);
  const [lang, setLang] = useState('en');
  const [activeNav, setActiveNav] = useState('menu'); // menu | orders | bill
  const [menuData, setMenuData] = useState({
    restaurant: { name: 'Rasa & Spice', tagline: 'Voice-First Dining', city: 'Pune', gst_rate: 0.05 },
    categories: [],
    items: [],
    customization_groups: [],
  });

  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [vegOnly, setVegOnly] = useState(false);

  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [detailDish, setDetailDish] = useState(null);
  const [selectedCustoms, setSelectedCustoms] = useState({});
  const [dishNotes, setDishNotes] = useState('');
  const [dishQty, setDishQty] = useState(1);

  const [recommendationBox, setRecommendationBox] = useState(null);
  const [compareDishes, setCompareDishes] = useState(null);

  const [orders, setOrders] = useState([]);
  const [clarifications, setClarifications] = useState([]);
  const [clarifyReply, setClarifyReply] = useState({});

  const [billData, setBillData] = useState(null);
  const [splitMode, setSplitMode] = useState('full');
  const [splitCount, setSplitCount] = useState(2);
  const [customPayAmount, setCustomPayAmount] = useState('');
  const [selectedBillLines, setSelectedBillLines] = useState([]);
  const [payMethod, setPayMethod] = useState('upi');
  const [payerLabel, setPayerLabel] = useState('Guest 1');

  const [shortageAlert, setShortageAlert] = useState(null);
  const [toast, setToast] = useState(null);
  const [placingOrder, setPlacingOrder] = useState(false);

  const showToast = useCallback((msg, tone = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 3500);
  }, []);

  const dishDisplayName = useCallback(
    (d) => {
      if (!d) return '';
      if (lang === 'mr' && d.name_mr) return d.name_mr;
      if (lang === 'hi' && d.name_hi) return d.name_hi;
      return d.name;
    },
    [lang]
  );

  const fetchMenuAndState = useCallback(async () => {
    try {
      const [mRes, oRes, cRes] = await Promise.all([
        fetch(`${API_BASE}/api/menu`),
        fetch(`${API_BASE}/api/orders?table_number=${tableNumber}`),
        fetch(`${API_BASE}/api/clarifications?table_number=${tableNumber}`),
      ]);
      if (mRes.ok) setMenuData(await mRes.json());
      if (oRes.ok) setOrders(await oRes.json());
      if (cRes.ok) setClarifications(await cRes.json());
    } catch {}
  }, [tableNumber]);

  const fetchBill = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/billing/${tableNumber}`);
      if (res.ok) setBillData(await res.json());
    } catch {}
  }, [tableNumber]);

  useEffect(() => {
    fetchMenuAndState();
  }, [fetchMenuAndState]);

  useEffect(() => {
    if (activeNav === 'bill') fetchBill();
  }, [activeNav, fetchBill]);

  useEffect(() => {
    const ws = new WebSocket(`${WS_URL}?role=customer&table=${tableNumber}`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'STOCK_UPDATED' || msg.type === 'MENU_UPDATED') {
          fetchMenuAndState();
        } else if (msg.type === 'ORDER_CREATED' || msg.type === 'ORDER_STATUS_UPDATED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) {
            fetchMenuAndState();
            if (msg.type === 'ORDER_STATUS_UPDATED') {
              showToast(`Order ${msg.payload.id}: ${msg.payload.status.toUpperCase()}`, 'success');
            }
          }
        } else if (msg.type === 'CLARIFICATION_REQUESTED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) {
            fetchMenuAndState();
            setActiveNav('orders');
            showToast('Kitchen sent a question!', 'warning');
          }
        } else if (msg.type === 'PAYMENT_RECORDED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) fetchBill();
        }
      } catch {}
    };
    return () => ws.close();
  }, [tableNumber, fetchMenuAndState, fetchBill, showToast]);

  const addItemToCart = useCallback(
    (dish, quantity = 1, customizations = [], special_instructions = '') => {
      if (!dish.available || dish.stock <= 0) {
        showToast(`${dish.name} is sold out`, 'error');
        return;
      }
      const delta = customizations.reduce((s, c) => s + Number(c.price_delta || 0), 0);
      const unitPrice = Number(dish.price) + delta;
      const customKey =
        dish.id +
        '::' +
        customizations
          .map((c) => c.label)
          .sort()
          .join('|') +
        '::' +
        special_instructions.trim().toLowerCase();

      setCart((prev) => {
        const idx = prev.findIndex((c) => c.customKey === customKey);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], quantity: updated[idx].quantity + quantity };
          return updated;
        }
        return [
          ...prev,
          {
            line_id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            customKey,
            dish_id: dish.id,
            name: dish.name,
            name_hi: dish.name_hi,
            name_mr: dish.name_mr,
            image_url: dish.image_url,
            quantity,
            base_price: dish.price,
            unit_price: unitPrice,
            customizations,
            special_instructions,
          },
        ];
      });
      showToast(`Added ${quantity} × ${dish.name}`, 'success');
    },
    [showToast]
  );

  const handleVoiceUiAction = useCallback(
    (action, payload) => {
      if (action === 'OPEN_DISH') {
        const found = menuData.items.find((d) => d.id === payload.dish_id);
        if (found) {
          setDetailDish(found);
          setDishQty(1);
          setSelectedCustoms({});
          setDishNotes('');
        }
      } else if (action === 'SHOW_RECOMMENDATIONS') {
        const matched = menuData.items.filter((d) => (payload.dish_ids || []).includes(d.id));
        if (matched.length > 0) {
          setRecommendationBox({ reason: payload.reason, dishes: matched });
          setActiveNav('menu');
        }
      } else if (action === 'COMPARE_DISHES') {
        const matched = menuData.items.filter((d) => (payload.dish_ids || []).includes(d.id));
        if (matched.length >= 2) setCompareDishes(matched);
      } else if (action === 'FILTER_CATEGORY') {
        setSelectedCategory(payload.category_id || 'all');
        setActiveNav('menu');
      } else if (action === 'ADD_TO_CART') {
        const found = menuData.items.find((d) => d.id === payload.dish_id);
        if (found) {
          const allOptions = menuData.customization_groups.flatMap((g) =>
            g.options.map((o) => ({ ...o, group_id: g.id, group_name: g.name }))
          );
          const matchedCustoms = (payload.customization_labels || [])
            .map((lbl) =>
              allOptions.find(
                (o) => o.label.toLowerCase().includes(lbl.toLowerCase()) || lbl.toLowerCase().includes(o.label.toLowerCase())
              )
            )
            .filter(Boolean);
          addItemToCart(found, payload.quantity || 1, matchedCustoms, payload.special_instructions || '');
        }
      } else if (action === 'REMOVE_FROM_CART') {
        setCart((prev) => prev.filter((c) => c.dish_id !== payload.dish_id));
      } else if (action === 'ORDER_PLACED') {
        setCart([]);
        setCartOpen(false);
        setActiveNav('orders');
        fetchMenuAndState();
        showToast(`Order ${payload.order?.id || ''} sent!`, 'success');
      } else if (action === 'SHOW_ORDER_STATUS') {
        fetchMenuAndState();
        setActiveNav('orders');
      } else if (action === 'OPEN_BILL') {
        fetchBill();
        setActiveNav('bill');
      } else if (action === 'SERVICE_REQUESTED') {
        showToast('Staff notified!', 'success');
      }
    },
    [menuData.items, menuData.customization_groups, addItemToCart, fetchMenuAndState, fetchBill, showToast]
  );

  const live = useGeminiLive({
    role: 'customer',
    tableNumber,
    lang,
    onUiAction: handleVoiceUiAction,
  });

  // Keep backend session cart synced in memory for voice place_order
  useEffect(() => {
    live.syncCart(
      cart.map((c) => ({
        dish_id: c.dish_id,
        dish: c.name,
        quantity: c.quantity,
        customizations: c.customizations,
        special_instructions: c.special_instructions,
      }))
    );
  }, [cart]); // eslint-disable-line react-hooks/exhaustive-deps

  const openDishModal = (dish) => {
    setDetailDish(dish);
    setDishQty(1);
    setDishNotes('');
    const defaults = {};
    for (const gid of dish.customization_group_ids || []) {
      const grp = menuData.customization_groups.find((g) => g.id === gid);
      if (grp && grp.required && grp.options.length > 0) {
        defaults[gid] = [grp.options[1] || grp.options[0]];
      }
    }
    setSelectedCustoms(defaults);
  };

  const toggleCustomOption = (group, opt) => {
    setSelectedCustoms((prev) => {
      const cur = prev[group.id] || [];
      if (group.type === 'single') return { ...prev, [group.id]: [opt] };
      const exists = cur.some((o) => o.id === opt.id);
      return { ...prev, [group.id]: exists ? cur.filter((o) => o.id !== opt.id) : [...cur, opt] };
    });
  };

  const confirmAddDetailToCart = () => {
    if (!detailDish) return;
    const customs = Object.values(selectedCustoms).flat();
    addItemToCart(detailDish, dishQty, customs, dishNotes);
    setDetailDish(null);
  };

  const placeCartOrder = async (overrideItems = null) => {
    const itemsToSubmit = overrideItems || cart;
    if (itemsToSubmit.length === 0) return;
    setPlacingOrder(true);
    try {
      const res = await fetch(`${API_BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table_number: tableNumber, customer_lang: lang, items: itemsToSubmit }),
      });
      const data = await res.json();
      if (res.status === 409) {
        setShortageAlert(data);
        for (const s of data.shortages || []) {
          await fetch(`${API_BASE}/api/lost-demand`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              dish_id: s.dish_id,
              dish_name: s.dish_name,
              table_number: tableNumber,
              requested_qty: s.requested_qty,
              available_qty: s.available_qty,
              price: s.price,
            }),
          });
        }
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Could not place order');
      setCart([]);
      setCartOpen(false);
      setShortageAlert(null);
      setActiveNav('orders');
      await fetchMenuAndState();
      showToast(`Order ${data.id} sent to kitchen!`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setPlacingOrder(false);
    }
  };

  const acceptShortageAvailableQty = () => {
    if (!shortageAlert) return;
    const updatedCart = cart
      .map((c) => {
        const s = shortageAlert.shortages?.find((sh) => sh.dish_id === c.dish_id);
        if (!s) return c;
        if (s.available_qty <= 0) return null;
        return { ...c, quantity: s.available_qty };
      })
      .filter(Boolean);
    setCart(updatedCart);
    setShortageAlert(null);
    if (updatedCart.length > 0) placeCartOrder(updatedCart);
  };

  const sendServiceRequest = async (type, message) => {
    const res = await fetch(`${API_BASE}/api/service-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: tableNumber, type, message }),
    });
    if (res.ok) showToast(`Requested: ${type.toUpperCase()}`, 'success');
  };

  const sendClarificationReply = async (clarId) => {
    const reply = (clarifyReply[clarId] || '').trim();
    if (!reply) return;
    const res = await fetch(`${API_BASE}/api/clarifications/${clarId}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reply, lang }),
    });
    if (res.ok) {
      setClarifyReply((p) => ({ ...p, [clarId]: '' }));
      fetchMenuAndState();
      showToast('Reply sent!', 'success');
    }
  };

  const submitPayment = async (amountToPay) => {
    if (!amountToPay || amountToPay <= 0) return;
    const res = await fetch(`${API_BASE}/api/billing/${tableNumber}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: amountToPay,
        method: payMethod,
        split_mode: splitMode,
        payer_label: payerLabel || 'Guest',
        items_covered: selectedBillLines,
      }),
    });
    if (res.ok) {
      setSelectedBillLines([]);
      setCustomPayAmount('');
      await fetchBill();
      showToast(`Paid ₹${amountToPay.toFixed(2)}!`, 'success');
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuData.items.filter((item) => {
      if (selectedCategory !== 'all' && item.category_id !== selectedCategory) return false;
      if (vegOnly && !item.is_veg) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.name_hi.toLowerCase().includes(q) ||
        item.name_mr.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.synonyms || []).some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [menuData.items, selectedCategory, vegOnly, searchQuery]);

  const cartSubtotal = cart.reduce((s, c) => s + c.unit_price * c.quantity, 0);
  const gstRate = menuData.restaurant?.gst_rate ?? 0.05;
  const cartGst = Math.round(cartSubtotal * gstRate * 100) / 100;
  const cartTotal = Math.round((cartSubtotal + cartGst) * 100) / 100;
  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const openClarifications = clarifications.filter((c) => c.status === 'open');

  const allBillLines = useMemo(() => {
    if (!billData?.orders) return [];
    return billData.orders.flatMap((o) =>
      o.items.map((it) => ({
        ...it,
        order_id: o.id,
        lineKey: `${o.id}:${it.line_id}`,
        lineTotalWithGst: Math.round(it.unit_price * it.quantity * (1 + gstRate) * 100) / 100,
      }))
    );
  }, [billData, gstRate]);

  const computedPayAmount = useMemo(() => {
    if (!billData) return 0;
    if (splitMode === 'full') return billData.balance_due;
    if (splitMode === 'equal') return Math.round((billData.balance_due / Math.max(1, splitCount)) * 100) / 100;
    if (splitMode === 'itemized') {
      return (
        Math.round(
          allBillLines
            .filter((l) => selectedBillLines.includes(l.lineKey))
            .reduce((s, l) => s + l.lineTotalWithGst, 0) * 100
        ) / 100
      );
    }
    return Math.min(billData.balance_due, Math.max(0, Number(customPayAmount || 0)));
  }, [billData, splitMode, splitCount, selectedBillLines, allBillLines, customPayAmount]);

  const isVoiceActive = live.status === 'listening' || live.status === 'speaking';

  return (
    <div className="min-h-screen bg-stone-200/70 flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-[#FAF7F2] shadow-2xl relative flex flex-col pb-32">
        {/* Toast */}
        {toast && (
          <div
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full shadow-lg text-xs font-bold flex items-center gap-2 ${
              toast.tone === 'error'
                ? 'bg-rose-600 text-white'
                : toast.tone === 'warning'
                ? 'bg-amber-400 text-stone-950'
                : 'bg-stone-900 text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>{toast.msg}</span>
          </div>
        )}

        {/* Compact Mobile Top Header */}
        <header className="sticky top-0 z-30 bg-[#FAF7F2]/95 backdrop-blur-md border-b border-stone-200/80 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#C2410C] to-[#EA580C] text-white flex items-center justify-center font-display text-lg font-bold shrink-0">
                R
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-base font-bold text-stone-900 truncate">
                  {menuData.restaurant?.name || 'Rasa & Spice'}
                </h1>
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#C2410C]">
                    <QrCode className="w-3 h-3" /> Table {tableNumber}
                  </span>
                  <select
                    value={tableNumber}
                    onChange={(e) => setTableNumber(Number(e.target.value))}
                    className="text-[10px] bg-stone-100 rounded-md px-1 py-0.5 text-stone-600"
                    aria-label="Table"
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <option key={n} value={n}>T{n}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="inline-flex bg-white border border-stone-200 rounded-xl p-0.5 shrink-0">
              {LANG_OPTIONS.map((l) => (
                <button
                  key={l.code}
                  onClick={() => setLang(l.code)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                    lang === l.code ? 'bg-stone-900 text-white' : 'text-stone-600'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Compact Voice-Only Waiter Hero (No Conversation Chat Log) */}
        <div className="px-4 pt-3">
          <div className="rounded-3xl bg-gradient-to-br from-[#1C1917] to-[#431407] text-white p-4 shadow-lg flex items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                <Volume2 className="w-3.5 h-3.5" />
                <span>Gemini Live Waiter</span>
              </div>
              <p className="font-display text-base font-bold leading-snug">
                {live.status === 'speaking'
                  ? 'Rasa is speaking…'
                  : live.status === 'listening'
                  ? 'Listening — speak naturally'
                  : live.status === 'connecting'
                  ? 'Connecting voice…'
                  : 'Order in Marathi, हिंदी or English'}
              </p>
              {/* Pure visual soundbars (no conversation text) */}
              <div className="flex items-center gap-1 h-3 pt-1">
                {[0.4, 0.9, 0.6, 1, 0.7, 0.5, 0.8].map((m, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-150 ${
                      isVoiceActive ? 'bg-amber-400' : 'bg-white/20'
                    }`}
                    style={{
                      height: isVoiceActive
                        ? `${Math.max(4, Math.round((live.status === 'speaking' ? 0.7 : live.micLevel + 0.25) * m * 14))}px`
                        : '4px',
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="relative shrink-0">
              {isVoiceActive && (
                <span className="absolute inset-0 rounded-2xl bg-amber-400/40 animate-pulse-ring" />
              )}
              <button
                onClick={() => (isVoiceActive ? live.stop() : live.start({ withMic: true }))}
                className={`relative z-10 px-4 py-3 rounded-2xl font-extrabold text-xs flex items-center gap-2 shadow-xl cursor-pointer ${
                  isVoiceActive
                    ? 'bg-emerald-400 text-stone-950'
                    : live.status === 'connecting'
                    ? 'bg-amber-300 text-stone-950'
                    : 'bg-gradient-to-r from-[#EA580C] to-[#F59E0B] text-white'
                }`}
              >
                {isVoiceActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>{isVoiceActive ? 'Stop' : 'Start Order'}</span>
              </button>
            </div>
          </div>

          {live.errorMsg && (
            <div className="mt-2 text-[11px] bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{live.errorMsg}</span>
            </div>
          )}
        </div>

        {/* Kitchen Clarification Alert */}
        {openClarifications.length > 0 && (
          <div className="mx-4 mt-3 bg-amber-50 border border-amber-300 rounded-2xl p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <MessageSquareWarning className="w-4 h-4 text-amber-600" />
              <span>Kitchen Question</span>
            </div>
            {openClarifications.map((c) => (
              <div key={c.id} className="space-y-2">
                <p className="text-xs font-semibold text-stone-900">
                  {lang === 'mr' ? c.question_mr : lang === 'hi' ? c.question_hi : c.question_en}
                </p>
                <div className="flex gap-2">
                  <input
                    value={clarifyReply[c.id] || ''}
                    onChange={(e) => setClarifyReply((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder="Reply..."
                    className="flex-1 px-3 py-1.5 text-xs bg-white border border-amber-200 rounded-xl"
                  />
                  <button
                    onClick={() => sendClarificationReply(c.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#C2410C] text-white text-xs font-bold"
                  >
                    Send
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB: MENU */}
        {activeNav === 'menu' && (
          <main className="px-4 pt-3 space-y-3">
            {/* Inline Live Editable Cart on Home Page once customer starts ordering */}
            {cart.length > 0 && (
              <section className="bg-white border-2 border-[#EA580C]/30 rounded-2xl p-3 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-[#C2410C] text-white flex items-center justify-center">
                      <ShoppingBag className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-display text-sm font-bold text-stone-900">
                      Your Order ({cartCount})
                    </span>
                  </div>
                  <span className="text-sm font-extrabold text-[#C2410C]">₹{cartTotal.toFixed(0)}</span>
                </div>

                {shortageAlert && (
                  <div className="bg-rose-50 border border-rose-300 rounded-xl p-2.5 space-y-1.5 text-[11px]">
                    {shortageAlert.shortages?.map((s) => (
                      <p key={s.dish_id} className="text-rose-800 font-semibold">
                        Only <strong>{s.available_qty}</strong> of {s.dish_name} left (requested {s.requested_qty}).
                      </p>
                    ))}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={acceptShortageAvailableQty}
                        className="px-2.5 py-1 rounded-lg bg-rose-700 text-white font-bold text-[10px]"
                      >
                        Order Available Only
                      </button>
                      {shortageAlert.alternatives?.slice(0, 2).map((alt) => (
                        <button
                          key={alt.id}
                          onClick={() => {
                            const fullAlt = menuData.items.find((m) => m.id === alt.id);
                            if (fullAlt) addItemToCart(fullAlt, 1);
                            setShortageAlert(null);
                          }}
                          className="px-2 py-1 rounded-lg bg-white border border-rose-200 text-[10px] font-semibold"
                        >
                          + {alt.name} (₹{alt.price})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {cart.map((line) => (
                    <div key={line.line_id} className="flex items-center justify-between gap-2 bg-stone-50 rounded-xl px-2.5 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-stone-900 truncate">{dishDisplayName(line)}</p>
                        {line.customizations?.length > 0 && (
                          <p className="text-[10px] text-[#C2410C] truncate">
                            {line.customizations.map((c) => c.label).join(' • ')}
                          </p>
                        )}
                        {line.special_instructions && (
                          <p className="text-[10px] text-stone-500 italic truncate">“{line.special_instructions}”</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1.5 bg-white border border-stone-200 rounded-lg px-1.5 py-0.5">
                          <button
                            onClick={() =>
                              setCart((p) =>
                                p
                                  .map((c) => (c.line_id === line.line_id ? { ...c, quantity: c.quantity - 1 } : c))
                                  .filter((c) => c.quantity > 0)
                              )
                            }
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-[11px] font-bold w-3 text-center">{line.quantity}</span>
                          <button
                            onClick={() =>
                              setCart((p) =>
                                p.map((c) => (c.line_id === line.line_id ? { ...c, quantity: c.quantity + 1 } : c))
                              )
                            }
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="text-xs font-bold w-10 text-right">₹{line.unit_price * line.quantity}</span>
                        <button
                          onClick={() => setCart((p) => p.filter((c) => c.line_id !== line.line_id))}
                          className="text-stone-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  disabled={placingOrder}
                  onClick={() => placeCartOrder()}
                  className="w-full py-2.5 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold text-xs shadow-sm disabled:opacity-50"
                >
                  {placingOrder ? 'Sending to Kitchen…' : `Confirm Order • ₹${cartTotal.toFixed(0)} (incl. GST)`}
                </button>
              </section>
            )}

            {/* Quick Table Assistance Horizontal Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {[
                { type: 'water', label: 'Water', icon: Droplets },
                { type: 'plates', label: 'Plates', icon: Utensils },
                { type: 'cutlery', label: 'Cutlery', icon: Utensils },
                { type: 'waiter', label: 'Waiter', icon: Bell },
              ].map((svc) => {
                const Icon = svc.icon;
                return (
                  <button
                    key={svc.type}
                    onClick={() => sendServiceRequest(svc.type, `Table ${tableNumber} needs ${svc.label}`)}
                    className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-stone-200 text-[11px] font-semibold text-stone-700"
                  >
                    <Icon className="w-3 h-3 text-[#C2410C]" />
                    {svc.label}
                  </button>
                );
              })}
            </div>

            {/* Voice-Triggered Recommendation Strip */}
            {recommendationBox && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-900 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-[#C2410C]" /> Recommended for You
                  </span>
                  <button onClick={() => setRecommendationBox(null)}>
                    <X className="w-4 h-4 text-stone-500" />
                  </button>
                </div>
                <p className="text-[11px] text-stone-600">{recommendationBox.reason}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {recommendationBox.dishes.map((d) => (
                    <div key={d.id} className="shrink-0 w-36 bg-white rounded-xl p-2 border border-amber-200 space-y-1">
                      <img src={`${API_BASE}${d.image_url}`} alt={d.name} className="w-full h-16 rounded-lg object-cover" />
                      <p className="text-[11px] font-bold truncate">{dishDisplayName(d)}</p>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-extrabold text-[#C2410C]">₹{d.price}</span>
                        <button
                          onClick={() => addItemToCart(d, 1)}
                          className="px-2 py-0.5 rounded-md bg-[#C2410C] text-white text-[10px] font-bold"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Search + Veg Toggle */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search dishes..."
                  className="w-full pl-9 pr-3 py-2 bg-white border border-stone-200 rounded-xl text-xs"
                />
              </div>
              <button
                onClick={() => setVegOnly((v) => !v)}
                className={`px-3 py-2 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 ${
                  vegOnly ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-stone-700 border-stone-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${vegOnly ? 'bg-white' : 'bg-emerald-600'}`} />
                Veg
              </button>
            </div>

            {/* Category Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold ${
                  selectedCategory === 'all' ? 'bg-stone-900 text-white' : 'bg-white text-stone-600 border border-stone-200'
                }`}
              >
                All
              </button>
              {menuData.categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold ${
                    selectedCategory === cat.id ? 'bg-[#C2410C] text-white' : 'bg-white text-stone-600 border border-stone-200'
                  }`}
                >
                  {lang === 'mr' ? cat.name_mr : lang === 'hi' ? cat.name_hi : cat.name}
                </button>
              ))}
            </div>

            {/* Compact 2-Column Mobile Dish Tiles ("Small Dialogues") */}
            <div className="grid grid-cols-2 gap-2.5">
              {filteredItems.map((dish) => {
                const soldOut = !dish.available || dish.stock <= 0;
                const lowStock = !soldOut && dish.stock <= 5;
                const spice = SPICE_BADGE[dish.spice_level] || SPICE_BADGE.medium;

                return (
                  <article
                    key={dish.id}
                    className={`bg-white rounded-2xl border border-stone-200/80 overflow-hidden shadow-xs flex flex-col ${
                      soldOut ? 'opacity-65' : ''
                    }`}
                  >
                    <div
                      onClick={() => openDishModal(dish)}
                      className="relative h-24 overflow-hidden bg-stone-100 cursor-pointer"
                    >
                      <img src={`${API_BASE}${dish.image_url}`} alt={dish.name} className="w-full h-full object-cover" />
                      <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded bg-white/95 flex items-center justify-center shadow-xs">
                        <span className={`w-2 h-2 rounded-full ${dish.is_veg ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                      </span>
                      {soldOut ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold">
                          Out
                        </span>
                      ) : lowStock ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-amber-400 text-stone-950 text-[9px] font-extrabold">
                          {dish.stock} left
                        </span>
                      ) : null}
                    </div>

                    <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                      <div onClick={() => openDishModal(dish)} className="cursor-pointer space-y-1">
                        <h3 className="font-display text-xs font-bold text-stone-900 leading-tight line-clamp-2">
                          {dishDisplayName(dish)}
                        </h3>
                        <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${spice.color}`}>
                          <Flame className="w-2.5 h-2.5" /> {spice.label}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-stone-100">
                        <span className="text-xs font-extrabold text-stone-900">₹{dish.price}</span>
                        <button
                          disabled={soldOut}
                          onClick={() => addItemToCart(dish, 1)}
                          className="px-2.5 py-1 rounded-lg bg-[#C2410C] text-white text-[10px] font-bold disabled:opacity-40 inline-flex items-center gap-0.5"
                        >
                          <Plus className="w-3 h-3" /> Add
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </main>
        )}

        {/* TAB: ORDERS */}
        {activeNav === 'orders' && (
          <main className="px-4 pt-4 space-y-3">
            <h2 className="font-display text-lg font-bold">Table {tableNumber} Orders</h2>
            {orders.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center text-xs text-stone-400 border border-stone-200">
                No orders yet. Tap Start Order or add dishes from the menu.
              </div>
            ) : (
              orders.map((ord) => (
                <div key={ord.id} className="bg-white border border-stone-200 rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs">{ord.id}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        ord.status === 'ready'
                          ? 'bg-emerald-100 text-emerald-800'
                          : ord.status === 'preparing'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {ord.status}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-stone-700">
                    {ord.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>{it.quantity} × {dishDisplayName(it)}</span>
                        <span className="font-semibold">₹{it.unit_price * it.quantity}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-stone-100 flex justify-between text-xs font-extrabold">
                    <span>Total (incl. GST)</span>
                    <span>₹{ord.total}</span>
                  </div>
                </div>
              ))
            )}
          </main>
        )}

        {/* TAB: BILL */}
        {activeNav === 'bill' && (
          <main className="px-4 pt-4 space-y-4">
            <h2 className="font-display text-lg font-bold">Table {tableNumber} Bill</h2>
            {!billData ? (
              <div className="bg-white rounded-2xl p-6 text-center text-xs text-stone-400">Loading bill…</div>
            ) : (
              <>
                <div className="bg-white rounded-2xl p-4 border border-stone-200 space-y-2 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span>₹{billData.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>GST (5%)</span>
                    <span>₹{billData.gst_amount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-stone-900">
                    <span>Grand Total</span>
                    <span>₹{billData.grand_total.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Paid</span>
                    <span>- ₹{billData.paid_amount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#C2410C] pt-2 border-t border-stone-100">
                    <span>Balance Due</span>
                    <span>₹{billData.balance_due.toFixed(2)}</span>
                  </div>
                </div>

                {billData.balance_due > 0 ? (
                  <div className="bg-white rounded-2xl p-4 border border-stone-200 space-y-3">
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { id: 'full', label: 'Full Bill' },
                        { id: 'equal', label: 'Equal Split' },
                        { id: 'itemized', label: 'My Items' },
                        { id: 'custom', label: 'Custom ₹' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          onClick={() => setSplitMode(m.id)}
                          className={`py-2 rounded-xl text-xs font-bold border ${
                            splitMode === m.id ? 'bg-stone-900 text-white border-stone-900' : 'border-stone-200 text-stone-700'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    {splitMode === 'equal' && (
                      <div className="flex items-center justify-between text-xs">
                        <span>Split between guests:</span>
                        <input
                          type="number"
                          min={2}
                          max={12}
                          value={splitCount}
                          onChange={(e) => setSplitCount(Number(e.target.value))}
                          className="w-16 px-2 py-1 border rounded-lg font-bold text-center"
                        />
                      </div>
                    )}

                    {splitMode === 'itemized' && (
                      <div className="max-h-36 overflow-y-auto space-y-1 border rounded-xl p-2">
                        {allBillLines.map((line) => (
                          <label key={line.lineKey} className="flex items-center justify-between text-xs p-1">
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={selectedBillLines.includes(line.lineKey)}
                                onChange={(e) =>
                                  setSelectedBillLines((prev) =>
                                    e.target.checked ? [...prev, line.lineKey] : prev.filter((k) => k !== line.lineKey)
                                  )
                                }
                              />
                              {line.quantity} × {line.name}
                            </span>
                            <span className="font-bold">₹{line.lineTotalWithGst}</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {splitMode === 'custom' && (
                      <input
                        type="number"
                        placeholder="Enter ₹ amount"
                        value={customPayAmount}
                        onChange={(e) => setCustomPayAmount(e.target.value)}
                        className="w-full px-3 py-2 border rounded-xl text-xs"
                      />
                    )}

                    <input
                      value={payerLabel}
                      onChange={(e) => setPayerLabel(e.target.value)}
                      placeholder="Guest Name"
                      className="w-full px-3 py-2 border rounded-xl text-xs"
                    />

                    <div className="flex gap-1.5">
                      {['upi', 'cash', 'card'].map((pm) => (
                        <button
                          key={pm}
                          onClick={() => setPayMethod(pm)}
                          className={`flex-1 py-1.5 rounded-lg text-xs font-bold uppercase border ${
                            payMethod === pm ? 'bg-[#C2410C] text-white border-[#C2410C]' : 'border-stone-200'
                          }`}
                        >
                          {pm}
                        </button>
                      ))}
                    </div>

                    {payMethod === 'upi' && billData.upi_qr && (
                      <div className="flex flex-col items-center py-2">
                        <img src={billData.upi_qr} alt="UPI QR" className="w-32 h-32 rounded-xl border p-1 bg-white" />
                        <span className="text-[10px] text-stone-500 mt-1">Scan to pay via UPI</span>
                      </div>
                    )}

                    <button
                      onClick={() => submitPayment(computedPayAmount)}
                      disabled={computedPayAmount <= 0}
                      className="w-full py-3 rounded-xl bg-emerald-600 text-white font-bold text-xs disabled:opacity-40"
                    >
                      Pay ₹{computedPayAmount.toFixed(2)}
                    </button>
                  </div>
                ) : (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-2 text-emerald-900 text-xs font-bold">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    Bill fully settled! Thank you for dining with us.
                  </div>
                )}
              </>
            )}
          </main>
        )}

        {/* Floating Cart Pill Above Bottom Nav when browsing Orders/Bill */}
        {cartCount > 0 && activeNav !== 'menu' && (
          <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-[420px]">
            <button
              onClick={() => setCartOpen(true)}
              className="w-full bg-stone-900 text-white rounded-2xl px-4 py-3 shadow-2xl flex items-center justify-between"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#EA580C] flex items-center justify-center">
                  <ShoppingBag className="w-4 h-4" />
                </span>
                <span className="text-xs font-bold">{cartCount} Items • View Cart</span>
              </div>
              <span className="text-sm font-extrabold text-amber-400">₹{cartTotal}</span>
            </button>
          </div>
        )}

        {/* Mobile Bottom Navigation Bar */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-white/95 backdrop-blur-md border-t border-stone-200 px-4 py-2 grid grid-cols-3 gap-2">
          {[
            { id: 'menu', label: 'Menu', icon: Home },
            { id: 'orders', label: `Orders (${orders.length})`, icon: Clock },
            { id: 'bill', label: 'Bill', icon: Receipt },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeNav === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveNav(tab.id)}
                className={`py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[11px] font-bold ${
                  active ? 'text-[#C2410C] bg-amber-50' : 'text-stone-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Dish Detail Bottom Sheet */}
        {detailDish && (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl max-h-[88vh] overflow-y-auto shadow-2xl">
              <div className="relative h-48">
                <img src={`${API_BASE}${detailDish.image_url}`} alt={detailDish.name} className="w-full h-full object-cover" />
                <button
                  onClick={() => setDetailDish(null)}
                  className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex justify-between items-start gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold">{dishDisplayName(detailDish)}</h3>
                    <p className="text-[11px] text-stone-400">{detailDish.name_mr} • {detailDish.stock} left</p>
                  </div>
                  <span className="text-lg font-extrabold text-[#C2410C]">₹{detailDish.price}</span>
                </div>
                <p className="text-xs text-stone-600">{detailDish.description}</p>

                {Object.keys(detailDish.attributes || {}).length > 0 && (
                  <div className="bg-stone-50 rounded-xl p-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
                    {Object.entries(detailDish.attributes).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-stone-400 block">{k}</span>
                        <span className="font-semibold text-stone-800">{String(v)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {(detailDish.customization_group_ids || []).map((gid) => {
                  const grp = menuData.customization_groups.find((g) => g.id === gid);
                  if (!grp) return null;
                  const chosen = selectedCustoms[gid] || [];
                  return (
                    <div key={gid} className="space-y-1.5">
                      <h4 className="text-xs font-bold text-stone-900">
                        {lang === 'mr' ? grp.name_mr : lang === 'hi' ? grp.name_hi : grp.name}
                      </h4>
                      <div className="grid grid-cols-2 gap-1.5">
                        {grp.options.map((opt) => {
                          const active = chosen.some((o) => o.id === opt.id);
                          return (
                            <button
                              key={opt.id}
                              onClick={() => toggleCustomOption(grp, opt)}
                              className={`px-2.5 py-2 rounded-xl border text-left text-[11px] font-semibold flex justify-between ${
                                active ? 'border-[#C2410C] bg-amber-50 text-[#C2410C]' : 'border-stone-200 text-stone-700'
                              }`}
                            >
                              <span>{lang === 'mr' ? opt.label_mr : lang === 'hi' ? opt.label_hi : opt.label}</span>
                              {opt.price_delta > 0 && <span>+₹{opt.price_delta}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                <input
                  value={dishNotes}
                  onChange={(e) => setDishNotes(e.target.value)}
                  placeholder="Special note (e.g., no onion)..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs"
                />

                <div className="flex items-center gap-2 pt-1">
                  <div className="flex items-center gap-1 bg-stone-100 rounded-xl p-1">
                    <button onClick={() => setDishQty((q) => Math.max(1, q - 1))} className="p-1.5">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-bold">{dishQty}</span>
                    <button
                      onClick={() => setDishQty((q) => Math.min(Math.max(1, detailDish.stock), q + 1))}
                      className="p-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    disabled={!detailDish.available || detailDish.stock <= 0}
                    onClick={confirmAddDetailToCart}
                    className="flex-1 py-2.5 rounded-xl bg-[#C2410C] text-white font-bold text-xs disabled:opacity-40"
                  >
                    Add • ₹
                    {(detailDish.price +
                      Object.values(selectedCustoms)
                        .flat()
                        .reduce((s, o) => s + Number(o.price_delta || 0), 0)) *
                      dishQty}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Voice-Triggered Comparison Bottom Sheet */}
        {compareDishes && (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl p-4 max-h-[85vh] overflow-y-auto space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-base flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-[#C2410C]" /> Compare Dishes
                </span>
                <button onClick={() => setCompareDishes(null)}><X className="w-4 h-4" /></button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {compareDishes.map((d) => (
                  <div key={d.id} className="border rounded-2xl p-2.5 space-y-2 text-xs">
                    <img src={`${API_BASE}${d.image_url}`} alt={d.name} className="w-full h-24 object-cover rounded-xl" />
                    <p className="font-bold">{dishDisplayName(d)}</p>
                    <p className="font-extrabold text-[#C2410C]">₹{d.price}</p>
                    <p className="text-[10px] text-stone-500">Spice: {d.spice_level} • {d.stock} left</p>
                    <button
                      onClick={() => {
                        addItemToCart(d, 1);
                        setCompareDishes(null);
                      }}
                      className="w-full py-1.5 rounded-lg bg-[#C2410C] text-white text-[11px] font-bold"
                    >
                      + Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Cart Bottom Sheet */}
        {cartOpen && (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl max-h-[88vh] flex flex-col shadow-2xl">
              <div className="p-4 border-b border-stone-200 flex items-center justify-between">
                <h3 className="font-display text-lg font-bold">Table {tableNumber} Cart</h3>
                <button onClick={() => setCartOpen(false)}><X className="w-5 h-5" /></button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {shortageAlert && (
                  <div className="bg-rose-50 border border-rose-300 rounded-2xl p-3 space-y-2 text-xs">
                    <p className="font-bold text-rose-900">Availability Notice</p>
                    {shortageAlert.shortages?.map((s) => (
                      <p key={s.dish_id} className="text-rose-800">
                        Requested {s.requested_qty} × {s.dish_name}, only <strong>{s.available_qty}</strong> left.
                      </p>
                    ))}
                    <div className="flex gap-2">
                      <button
                        onClick={acceptShortageAvailableQty}
                        className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold text-[11px]"
                      >
                        Order Available Only
                      </button>
                      <button
                        onClick={() => setShortageAlert(null)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-[11px] font-semibold"
                      >
                        Edit Manually
                      </button>
                    </div>
                    {shortageAlert.alternatives?.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {shortageAlert.alternatives.map((alt) => (
                          <button
                            key={alt.id}
                            onClick={() => {
                              const fullAlt = menuData.items.find((m) => m.id === alt.id);
                              if (fullAlt) addItemToCart(fullAlt, 1);
                              setShortageAlert(null);
                            }}
                            className="px-2 py-1 rounded-lg bg-white border text-[10px] font-semibold"
                          >
                            + {alt.name} (₹{alt.price})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {cart.map((line) => (
                  <div key={line.line_id} className="bg-stone-50 rounded-2xl p-2.5 border border-stone-200/70 flex gap-2.5">
                    <img src={`${API_BASE}${line.image_url}`} alt={line.name} className="w-14 h-14 rounded-xl object-cover shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <h4 className="font-bold text-xs">{dishDisplayName(line)}</h4>
                        <button onClick={() => setCart((p) => p.filter((c) => c.line_id !== line.line_id))}>
                          <Trash2 className="w-3.5 h-3.5 text-stone-400" />
                        </button>
                      </div>
                      {line.customizations?.length > 0 && (
                        <p className="text-[10px] text-[#C2410C]">{line.customizations.map((c) => c.label).join(' • ')}</p>
                      )}
                      {line.special_instructions && (
                        <p className="text-[10px] text-stone-500 italic">“{line.special_instructions}”</p>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <div className="inline-flex items-center gap-2 bg-white border rounded-lg px-1.5 py-0.5">
                          <button
                            onClick={() =>
                              setCart((p) =>
                                p
                                  .map((c) => (c.line_id === line.line_id ? { ...c, quantity: c.quantity - 1 } : c))
                                  .filter((c) => c.quantity > 0)
                              )
                            }
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="text-xs font-bold">{line.quantity}</span>
                          <button
                            onClick={() =>
                              setCart((p) =>
                                p.map((c) => (c.line_id === line.line_id ? { ...c, quantity: c.quantity + 1 } : c))
                              )
                            }
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="font-bold text-xs">₹{line.unit_price * line.quantity}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {cart.length > 0 && (
                <div className="p-4 border-t border-stone-200 bg-stone-50 space-y-2.5">
                  <div className="flex justify-between text-sm font-extrabold">
                    <span>Total (incl. 5% GST)</span>
                    <span>₹{cartTotal.toFixed(2)}</span>
                  </div>
                  <button
                    disabled={placingOrder}
                    onClick={() => placeCartOrder()}
                    className="w-full py-3 rounded-xl bg-[#C2410C] text-white font-bold text-xs disabled:opacity-50"
                  >
                    {placingOrder ? 'Sending…' : 'Confirm & Send to Kitchen'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
