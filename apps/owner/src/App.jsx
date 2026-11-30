import React, { useCallback, useEffect, useState } from 'react';
import {
  Mic,
  Square,
  BarChart3,
  TrendingDown,
  UtensilsCrossed,
  QrCode,
  Receipt,
  Plus,
  Trash2,
  Edit3,
  Upload,
  Sparkles,
  AlertTriangle,
  Printer,
  RefreshCw,
  X,
  CheckCircle2,
  IndianRupee,
} from 'lucide-react';
import { useGeminiLive } from './hooks/useGeminiLive';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

const VOICE_LANG_OPTIONS = [
  { code: 'mr', label: 'मराठी (Marathi)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'en', label: 'English (India)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'gu', label: 'ગુજરાતી (Gujarati)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [lang, setLang] = useState('mr');
  const [menuData, setMenuData] = useState({ restaurant: null, categories: [], items: [], customization_groups: [] });
  const [analytics, setAnalytics] = useState({ summary: {}, dish_breakdown: [], lost_demand_events: [], pending_payments: [], recent_payments: [] });
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [highlightedDishId, setHighlightedDishId] = useState(null);
  const [toast, setToast] = useState(null);

  const [dishModalOpen, setDishModalOpen] = useState(false);
  const [editingDish, setEditingDish] = useState(null);
  const [dishForm, setDishForm] = useState({
    name: '',
    name_hi: '',
    name_mr: '',
    category_id: 'cat-maha',
    price: 120,
    stock: 20,
    is_veg: true,
    spice_level: 'medium',
    portion_size: '1 Plate',
    description: '',
    synonymsText: '',
    customAttrs: [{ key: 'Serving Style', value: 'Traditional' }],
    customization_group_ids: [],
  });

  const [digitizeOpen, setDigitizeOpen] = useState(false);
  const [digitizeText, setDigitizeText] = useState('');
  const [digitizeFile, setDigitizeFile] = useState(null);
  const [extractedDishes, setExtractedDishes] = useState([]);
  const [digitizing, setDigitizing] = useState(false);

  const [newTableNum, setNewTableNum] = useState('');
  const [newTableName, setNewTableName] = useState('');
  const [qrCards, setQrCards] = useState({});
  const [voiceKeySet, setVoiceKeySet] = useState(true);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const fetchAll = useCallback(async () => {
    try {
      const [mRes, aRes, tRes, oRes, hRes] = await Promise.all([
        fetch(`${API_BASE}/api/menu`),
        fetch(`${API_BASE}/api/analytics`),
        fetch(`${API_BASE}/api/tables`),
        fetch(`${API_BASE}/api/orders`),
        fetch(`${API_BASE}/api/health`),
      ]);
      if (mRes.ok) setMenuData(await mRes.json());
      if (aRes.ok) setAnalytics(await aRes.json());
      if (tRes.ok) setTables(await tRes.json());
      if (oRes.ok) setOrders(await oRes.json());
      if (hRes.ok) {
        const h = await hRes.json();
        setVoiceKeySet(Boolean(h.gemini_live_configured));
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    const ws = new WebSocket(`${WS_URL}?role=owner`);
    ws.onmessage = () => fetchAll();
    return () => ws.close();
  }, [fetchAll]);

  const live = useGeminiLive({
    role: 'owner',
    lang,
    onUiAction: (action, payload) => {
      if (action === 'OWNER_NAVIGATE') {
        if (payload.view) setActiveTab(payload.view);
        if (payload.highlight_dish_id) setHighlightedDishId(payload.highlight_dish_id);
        fetchAll();
      }
    },
  });

  const openCreateDish = () => {
    setEditingDish(null);
    setDishForm({
      name: '',
      name_hi: '',
      name_mr: '',
      category_id: menuData.categories[0]?.id || 'cat-maha',
      price: 120,
      stock: 20,
      is_veg: true,
      spice_level: 'medium',
      portion_size: '1 Serving',
      description: '',
      synonymsText: '',
      customAttrs: [{ key: 'Regional Style', value: 'House Special' }],
      customization_group_ids: [],
    });
    setDishModalOpen(true);
  };

  const openEditDish = (d) => {
    setEditingDish(d);
    const attrs = Object.entries(d.attributes || {}).map(([key, value]) => ({ key, value: String(value) }));
    setDishForm({
      name: d.name,
      name_hi: d.name_hi || '',
      name_mr: d.name_mr || '',
      category_id: d.category_id,
      price: d.price,
      stock: d.stock,
      is_veg: d.is_veg,
      spice_level: d.spice_level || 'medium',
      portion_size: d.portion_size || '1 Serving',
      description: d.description || '',
      synonymsText: (d.synonyms || []).join(', '),
      customAttrs: attrs.length ? attrs : [{ key: '', value: '' }],
      customization_group_ids: d.customization_group_ids || [],
    });
    setDishModalOpen(true);
  };

  const saveDish = async (e) => {
    e.preventDefault();
    const attributes = {};
    for (const pair of dishForm.customAttrs) {
      if (pair.key.trim() && pair.value.trim()) attributes[pair.key.trim()] = pair.value.trim();
    }
    const payload = {
      name: dishForm.name,
      name_hi: dishForm.name_hi || dishForm.name,
      name_mr: dishForm.name_mr || dishForm.name,
      category_id: dishForm.category_id,
      price: Number(dishForm.price),
      stock: Number(dishForm.stock),
      is_veg: dishForm.is_veg,
      spice_level: dishForm.spice_level,
      portion_size: dishForm.portion_size,
      description: dishForm.description,
      synonyms: dishForm.synonymsText.split(',').map((s) => s.trim()).filter(Boolean),
      attributes,
      customization_group_ids: dishForm.customization_group_ids,
    };

    const url = editingDish ? `${API_BASE}/api/menu/items/${editingDish.id}` : `${API_BASE}/api/menu/items`;
    const method = editingDish ? 'PUT' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setDishModalOpen(false);
      await fetchAll();
      showToast(editingDish ? 'Dish updated!' : 'Dish added!');
    }
  };

  const deleteDish = async (id) => {
    await fetch(`${API_BASE}/api/menu/items/${id}`, { method: 'DELETE' });
    fetchAll();
    showToast('Dish removed');
  };

  const runMenuDigitizer = async () => {
    setDigitizing(true);
    try {
      const formData = new FormData();
      if (digitizeText.trim()) formData.append('text', digitizeText);
      if (digitizeFile) formData.append('file', digitizeFile);
      const res = await fetch(`${API_BASE}/api/menu/digitize`, { method: 'POST', body: formData });
      const data = await res.json();
      setExtractedDishes(data.extracted || []);
    } finally {
      setDigitizing(false);
    }
  };

  const publishExtractedDishes = async () => {
    for (const d of extractedDishes) {
      await fetch(`${API_BASE}/api/menu/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(d),
      });
    }
    setExtractedDishes([]);
    setDigitizeOpen(false);
    await fetchAll();
    showToast('Published extracted dishes!');
  };

  const createTable = async (e) => {
    e.preventDefault();
    if (!newTableNum) return;
    const res = await fetch(`${API_BASE}/api/tables`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table_number: Number(newTableNum), name: newTableName || `Table ${newTableNum}`, capacity: 4 }),
    });
    if (res.ok) {
      setNewTableNum('');
      setNewTableName('');
      fetchAll();
      showToast('Table added!');
    }
  };

  const generateQr = async (tableNum) => {
    const res = await fetch(`${API_BASE}/api/tables/${tableNum}/qr`);
    if (res.ok) {
      const data = await res.json();
      setQrCards((prev) => ({ ...prev, [tableNum]: data }));
    }
  };

  const resetTable = async (tableNum) => {
    await fetch(`${API_BASE}/api/tables/${tableNum}/reset`, { method: 'POST' });
    fetchAll();
    showToast(`Table ${tableNum} cleared`);
  };

  const confirmCounterPayment = async (paymentId) => {
    const res = await fetch(`${API_BASE}/api/payments/${paymentId}/confirm`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      await fetchAll();
      showToast(data.table_freed ? `Bill confirmed paid! Table ${data.payment.table_number} is now free.` : 'Payment confirmed!');
    }
  };

  const rejectCounterPayment = async (paymentId) => {
    const res = await fetch(`${API_BASE}/api/payments/${paymentId}/reject`, { method: 'POST' });
    if (res.ok) {
      await fetchAll();
      showToast('Counter payment request declined.');
    }
  };

  const sum = analytics.summary || {};
  const pendingCounterPayments = analytics.pending_payments || [];
  const isVoiceActive = live.status === 'listening' || live.status === 'speaking' || live.status === 'connecting';

  return (
    <div className="min-h-screen bg-[#DDE2DE] flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-[#F7F8F6] text-[#1B2420] shadow-2xl relative flex flex-col pb-24">
        {toast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-[#1B2420] text-white px-4 py-2 rounded-full shadow-lg text-xs font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#E3A01B]" />
            {toast}
          </div>
        )}

        {/* Kokum & Ink Owner Header */}
        <header className="sticky top-0 z-30 bg-[#1B2420] text-white px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#7A1E48] text-[#E3A01B] flex items-center justify-center font-display text-lg font-bold shrink-0">
              R
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base font-bold truncate leading-tight">
                {menuData.restaurant?.name || 'Rasa & Spice'}
              </h1>
              <p className="text-[10px] font-bold text-[#E3A01B] uppercase tracking-wider">Owner Pocket ERP</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              aria-label="Voice assistant language"
              className="bg-white/15 border border-white/25 text-white rounded-full px-2.5 py-1 text-[11px] font-bold max-w-[135px]"
            >
              {VOICE_LANG_OPTIONS.map((l) => (
                <option key={l.code} value={l.code} className="text-[#1B2420]">
                  🎙 {l.label}
                </option>
              ))}
            </select>
            <button onClick={fetchAll} className="p-2 rounded-full bg-white/10 text-white">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Owner Voice ERP Card with Haldi Mic Rings */}
        <section className="px-4 pt-3 pb-1">
          <div className="bg-white rounded-3xl border border-[#C3CBC5] p-3.5 flex items-center justify-between gap-3 shadow-xs">
            <div className="space-y-0.5 min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#7A1E48]">Voice Business ERP</span>
              <p className="font-display text-sm font-bold text-[#1B2420]">
                {live.status === 'connecting'
                  ? 'Connecting…'
                  : live.status === 'speaking'
                  ? 'Speaking…'
                  : live.status === 'listening'
                  ? 'Listening — ask sales, stock or prices'
                  : 'Tap Mic to manage business'}
              </p>
              <p className="text-[11px] text-[#4A5650]">“आज किती विक्री?” • “मिसळ ९० रुपये करा”</p>
              {!voiceKeySet && <p className="text-[10px] font-bold text-[#B87D0C]">GEMINI_API_KEY not set — dashboard & bills work without key</p>}
            </div>

            <div className="relative grid place-items-center h-20 w-20 shrink-0">
              <div
                className="mic-rings pointer-events-none absolute inset-0"
                data-active={isVoiceActive}
                style={{ '--lvl': live.status === 'speaking' ? 0.65 : live.micLevel }}
              />
              <button
                onClick={() => (isVoiceActive ? live.stop() : live.start({ withMic: true }))}
                className={`relative z-10 grid place-items-center h-14 w-14 rounded-full text-[#3A0C22] shadow-md cursor-pointer ${
                  isVoiceActive ? 'bg-[#EBB232] scale-105' : 'bg-[#E3A01B]'
                }`}
              >
                {isVoiceActive ? <Square className="w-5 h-5" fill="currentColor" /> : <Mic className="w-6 h-6" />}
              </button>
            </div>
          </div>

          {live.errorMsg && (
            <div className="mt-2 text-[11px] bg-[#F8DEDA] border border-[#C2372B]/30 text-[#9E2A20] rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{live.errorMsg}</span>
            </div>
          )}
        </section>

        {/* TAB 1: PULSE (HOME) */}
        {activeTab === 'overview' && (
          <main className="px-4 pt-3 space-y-4">
            <section
              className={`rounded-2xl p-3.5 border space-y-2.5 ${
                pendingCounterPayments.length > 0
                  ? 'bg-[#FCEFC9] border-[#E3A01B]'
                  : 'bg-white border-[#DDE2DE]'
              }`}
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-[#1B2420] flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-[#7A1E48]" />
                  Pending Bills ({pendingCounterPayments.length})
                </h2>
                <button
                  onClick={() => setActiveTab('bills')}
                  className="text-[11px] font-bold text-[#7A1E48]"
                >
                  All Bills →
                </button>
              </div>
              {pendingCounterPayments.length === 0 ? (
                <p className="text-[11px] text-[#4A5650]">
                  No pay-at-counter bills waiting right now. PhonePe payments settle automatically.
                </p>
              ) : (
                pendingCounterPayments.map((p) => (
                  <div key={p.id} className="bg-white rounded-xl p-3 border border-[#E3A01B]/40 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold">Table {p.table_number} • {p.payer_label}</p>
                      <p className="text-[11px] text-[#7A1E48] font-extrabold">₹{Number(p.amount).toFixed(2)} • Pay at Counter</p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        onClick={() => confirmCounterPayment(p.id)}
                        className="px-3 py-1.5 rounded-full bg-[#2F6B4F] text-white text-[10px] font-bold"
                      >
                        Bill Paid
                      </button>
                      <button
                        onClick={() => rejectCounterPayment(p.id)}
                        className="px-2 py-1.5 rounded-full bg-[#EEF1EE] text-[#9E2A20] text-[10px] font-bold"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </section>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-2xl p-3.5 border border-[#DDE2DE]">
                <span className="text-[10px] font-bold text-[#7D8A82] uppercase">Total Sales</span>
                <p className="text-xl font-extrabold text-[#1B2420] mt-0.5 flex items-center">
                  <IndianRupee className="w-4 h-4 text-[#7A1E48]" />
                  {Number(sum.total_revenue || 0).toFixed(0)}
                </p>
                <span className="text-[11px] text-[#2F6B4F] font-semibold">{sum.total_orders || 0} orders</span>
              </div>

              <div className="bg-white rounded-2xl p-3.5 border border-[#DDE2DE]">
                <span className="text-[10px] font-bold text-[#7D8A82] uppercase">Collected</span>
                <p className="text-xl font-extrabold text-[#2F6B4F] mt-0.5">₹{Number(sum.collected_revenue || 0).toFixed(0)}</p>
                <span className="text-[11px] text-[#4A5650]">UPI & Cash</span>
              </div>

              <div className="bg-white rounded-2xl p-3.5 border border-[#DDE2DE]">
                <span className="text-[10px] font-bold text-[#7D8A82] uppercase">Active Tables</span>
                <p className="text-xl font-extrabold text-[#1B2420] mt-0.5">
                  {sum.occupied_tables || 0}/{sum.total_tables || 8}
                </p>
                <span className="text-[11px] text-[#B87D0C] font-semibold">{sum.active_orders || 0} in kitchen</span>
              </div>

              <div
                onClick={() => setActiveTab('lost-demand')}
                className="bg-[#F8DEDA] rounded-2xl p-3.5 border border-[#C2372B]/30 cursor-pointer"
              >
                <span className="text-[10px] font-bold text-[#9E2A20] uppercase">Missed Demand</span>
                <p className="text-xl font-extrabold text-[#9E2A20] mt-0.5">₹{Number(sum.lost_demand_revenue || 0).toFixed(0)}</p>
                <span className="text-[11px] text-[#9E2A20] font-semibold">{sum.lost_demand_portions || 0} missed →</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-[#DDE2DE] space-y-3">
              <h2 className="font-display text-sm font-bold">Sold vs. Unfulfilled Demand</h2>
              <div className="space-y-2.5">
                {(analytics.dish_breakdown || []).slice(0, 6).map((d) => {
                  const maxVal = Math.max(10, ...analytics.dish_breakdown.map((x) => x.sold_qty + x.lost_qty));
                  return (
                    <div key={d.dish_id} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-semibold">
                        <span className="truncate">{d.name}</span>
                        <span className="shrink-0">
                          <span className="text-[#2F6B4F]">{d.sold_qty} sold</span>
                          {d.lost_qty > 0 && <span className="text-[#C2372B] ml-1.5">+{d.lost_qty} missed</span>}
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#EEF1EE] rounded-full overflow-hidden flex">
                        <div className="bg-[#2F6B4F] h-full" style={{ width: `${(d.sold_qty / maxVal) * 100}%` }} />
                        <div className="bg-[#C2372B] h-full" style={{ width: `${(d.lost_qty / maxVal) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </main>
        )}

        {/* TAB 2: MISSED ₹ */}
        {activeTab === 'lost-demand' && (
          <main className="px-4 pt-3 space-y-3">
            <div className="bg-[#7A1E48] text-white rounded-2xl p-4 flex justify-between items-center">
              <div>
                <h2 className="font-display text-base font-bold">Lost-Demand Insights</h2>
                <p className="text-[11px] text-[#F3D5E2]">Unfulfilled portions due to stockouts</p>
              </div>
              <span className="text-xl font-extrabold text-[#E3A01B]">₹{Number(sum.lost_demand_revenue || 0).toFixed(0)}</span>
            </div>

            <div className="space-y-2.5">
              {(analytics.dish_breakdown || [])
                .filter((d) => d.lost_qty > 0 || d.current_stock <= 5)
                .map((d) => (
                  <div key={d.dish_id} className="bg-white rounded-2xl border border-[#DDE2DE] p-3.5 space-y-1.5">
                    <div className="flex justify-between items-start">
                      <h3 className="font-bold text-xs">{d.name}</h3>
                      <span className="text-xs font-extrabold text-[#C2372B]">₹{d.lost_revenue} missed</span>
                    </div>
                    <div className="flex gap-3 text-[11px] text-[#4A5650]">
                      <span>Sold: <strong className="text-[#2F6B4F]">{d.sold_qty}</strong></span>
                      <span>Missed: <strong className="text-[#C2372B]">{d.lost_qty}</strong></span>
                      <span>Stock: <strong>{d.current_stock}</strong></span>
                    </div>
                    <p className="text-[11px] font-semibold text-[#B87D0C] bg-[#FCEFC9] rounded-xl px-2.5 py-1">
                      Prep +{Math.max(10, d.lost_qty + 8)} portions before peak hours
                    </p>
                  </div>
                ))}
            </div>

            <div className="bg-white rounded-2xl border border-[#DDE2DE] p-3.5 space-y-2">
              <h3 className="font-bold text-xs">Recent Shortage Events</h3>
              {(analytics.lost_demand_events || []).map((ev) => (
                <div key={ev.id} className="text-[11px] bg-[#F7F8F6] p-2.5 rounded-xl space-y-1">
                  <div>
                    <strong>Table {ev.table_number}:</strong> Wanted {ev.requested_qty} × {ev.dish_name} (only {ev.available_qty} left)
                  </div>
                  {ev.accepted_alternative_dish_name && (
                    <span className="inline-block px-2 py-0.5 rounded-full bg-[#DDEEE4] text-[#245540] font-semibold text-[10px]">
                      Switched to {ev.accepted_alternative_dish_name}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </main>
        )}

        {/* TAB 3: MENU & DIGITIZER */}
        {activeTab === 'menu' && (
          <main className="px-4 pt-3 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setDigitizeOpen(true)}
                className="py-2.5 rounded-full bg-[#FCEFC9] text-[#3A0C22] font-bold text-xs border border-[#E3A01B] inline-flex items-center justify-center gap-1"
              >
                <Upload className="w-3.5 h-3.5" /> Digitize Menu
              </button>
              <button
                onClick={openCreateDish}
                className="py-2.5 rounded-full bg-[#7A1E48] text-white font-bold text-xs inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Dish
              </button>
            </div>

            <div className="space-y-2.5">
              {menuData.items.map((d) => (
                <div
                  key={d.id}
                  className={`bg-white rounded-2xl border p-3 space-y-2 ${
                    highlightedDishId === d.id ? 'border-[#7A1E48] ring-2 ring-[#E3A01B]' : 'border-[#DDE2DE]'
                  }`}
                >
                  <div className="flex gap-3">
                    <img src={`${API_BASE}${d.image_url}`} alt={d.name} className="w-14 h-14 rounded-xl object-cover shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-2">
                        <h3 className="font-bold text-xs truncate">{d.name}</h3>
                        <span className="font-extrabold text-xs text-[#7A1E48]">₹{d.price}</span>
                      </div>
                      <p className="text-[10px] text-[#4A5650] truncate">{d.name_mr}</p>
                      <p className={`text-[11px] font-bold ${d.stock <= 5 ? 'text-[#C2372B]' : 'text-[#2F6B4F]'}`}>
                        {d.stock} left
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-1 border-t border-[#EEF1EE]">
                    <button onClick={() => openEditDish(d)} className="px-3 py-1 rounded-full bg-[#EEF1EE] text-[11px] font-bold inline-flex items-center gap-1">
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                    <button onClick={() => deleteDish(d.id)} className="px-3 py-1 rounded-full bg-[#F8DEDA] text-[#9E2A20] text-[11px] font-bold inline-flex items-center gap-1">
                      <Trash2 className="w-3 h-3" /> Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </main>
        )}

        {/* TAB 4: TABLES & QR */}
        {activeTab === 'tables' && (
          <main className="px-4 pt-3 space-y-3">
            <form onSubmit={createTable} className="bg-white rounded-2xl border border-[#DDE2DE] p-3 grid grid-cols-3 gap-2">
              <input
                type="number"
                value={newTableNum}
                onChange={(e) => setNewTableNum(e.target.value)}
                placeholder="Table #"
                className="px-2.5 py-2 border rounded-xl text-xs"
              />
              <input
                value={newTableName}
                onChange={(e) => setNewTableName(e.target.value)}
                placeholder="Name"
                className="px-2.5 py-2 border rounded-xl text-xs"
              />
              <button type="submit" className="rounded-full bg-[#7A1E48] text-white text-xs font-bold">
                + Add
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2.5">
              {tables.map((t) => {
                const qr = qrCards[t.table_number];
                return (
                  <div key={t.id} className="bg-white rounded-2xl border border-[#DDE2DE] p-3 space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="font-bold text-xs">Table {t.table_number}</h3>
                        <p className="text-[10px] text-[#4A5650]">{t.capacity} Seats</p>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                          t.status === 'occupied' ? 'bg-[#FCEFC9] text-[#B87D0C]' : 'bg-[#DDEEE4] text-[#245540]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>

                    {qr && (
                      <div className="bg-[#FCEFC9]/50 border border-[#E3A01B] rounded-xl p-2 text-center space-y-1">
                        <img src={qr.qr_data_url} alt="QR" className="w-24 h-24 mx-auto rounded bg-white p-0.5" />
                        <div className="flex justify-center gap-1">
                          <a href={qr.qr_data_url} download={`table-${t.table_number}-qr.png`} className="px-2 py-0.5 rounded-full bg-[#1B2420] text-white text-[9px] font-bold">
                            Save
                          </a>
                          <button onClick={() => window.print()} className="px-2 py-0.5 rounded-full bg-white border text-[9px] font-bold inline-flex items-center gap-0.5">
                            <Printer className="w-2.5 h-2.5" /> Print
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex gap-1">
                      <button
                        onClick={() => generateQr(t.table_number)}
                        className="flex-1 py-1.5 rounded-full bg-[#1B2420] text-white text-[10px] font-bold"
                      >
                        {qr ? 'Refresh' : 'QR Code'}
                      </button>
                      {t.status !== 'available' && (
                        <button onClick={() => resetTable(t.table_number)} className="px-2 py-1.5 rounded-full bg-[#EEF1EE] text-[10px] font-bold">
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </main>
        )}

        {/* TAB 5: BILLS & ORDERS */}
        {(activeTab === 'bills' || activeTab === 'orders') && (
          <main className="px-4 pt-3 space-y-3">
            <div
              className={`rounded-2xl p-3.5 border space-y-2 ${
                pendingCounterPayments.length > 0 ? 'bg-[#FCEFC9] border-[#E3A01B]' : 'bg-white border-[#DDE2DE]'
              }`}
            >
              <h2 className="font-display text-sm font-bold text-[#1B2420]">
                Pending Bills — Pay at Counter ({pendingCounterPayments.length})
              </h2>
              {pendingCounterPayments.length === 0 ? (
                <p className="text-xs text-[#4A5650]">No pending counter bills right now.</p>
              ) : (
                pendingCounterPayments.map((p) => (
                  <div key={p.id} className="bg-white rounded-xl p-3 border border-[#E3A01B]/40 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold">Table {p.table_number} • {p.payer_label}</p>
                      <p className="text-[11px] text-[#7A1E48] font-extrabold">₹{Number(p.amount).toFixed(2)} • Pay at Counter</p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        onClick={() => confirmCounterPayment(p.id)}
                        className="px-3 py-1.5 rounded-full bg-[#2F6B4F] text-white text-[10px] font-bold"
                      >
                        Bill Paid & Free Table
                      </button>
                      <button
                        onClick={() => rejectCounterPayment(p.id)}
                        className="px-2 py-1.5 rounded-full bg-[#EEF1EE] text-[#9E2A20] text-[10px] font-bold"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <h2 className="font-display text-sm font-bold pt-1">Paid Bills</h2>
            <div className="space-y-2">
              {(analytics.recent_payments || []).length === 0 ? (
                <p className="text-xs text-[#7D8A82]">No settled bills yet.</p>
              ) : (
                (analytics.recent_payments || []).map((p) => (
                  <div key={p.id} className="bg-[#DDEEE4]/70 rounded-2xl border border-[#2F6B4F]/30 p-3 flex justify-between items-center text-xs">
                    <div>
                      <span className="font-bold">Table {p.table_number} • {p.payer_label}</span>
                      <p className="text-[10px] text-[#4A5650]">{p.method.toUpperCase()} • {p.split_mode}</p>
                    </div>
                    <span className="font-extrabold text-[#245540]">₹{Number(p.amount).toFixed(2)}</span>
                  </div>
                ))
              )}
            </div>

            <h2 className="font-display text-sm font-bold pt-2">Recent Orders</h2>
            <div className="space-y-2">
              {orders.map((o) => (
                <div key={o.id} className="bg-white rounded-2xl border border-[#DDE2DE] p-3 flex justify-between items-center text-xs">
                  <div className="min-w-0 pr-2">
                    <span className="font-bold">{o.id} • Table {o.table_number}</span>
                    <p className="text-[11px] text-[#4A5650] truncate">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-extrabold">₹{o.total}</span>
                    <span className="block text-[10px] uppercase font-bold text-[#7A1E48]">{o.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </main>
        )}

        {/* Mobile Bottom Tab Bar */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-white/95 backdrop-blur-md border-t border-[#DDE2DE] px-2 py-2 grid grid-cols-5 gap-1">
          {[
            { id: 'overview', label: 'Pulse', icon: BarChart3 },
            { id: 'lost-demand', label: 'Missed ₹', icon: TrendingDown },
            { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
            { id: 'tables', label: 'Tables', icon: QrCode },
            { id: 'bills', label: 'Bills', icon: Receipt, badge: pendingCounterPayments.length },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id || (tab.id === 'bills' && activeTab === 'orders');
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative py-1.5 rounded-2xl flex flex-col items-center gap-0.5 text-[10px] font-bold ${
                  active ? 'text-[#7A1E48] bg-[#FBEFF4]' : 'text-[#4A5650]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span className="absolute top-1 right-2 px-1.5 rounded-full bg-[#C2372B] text-white text-[9px] font-extrabold">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Add/Edit Dish Bottom Sheet */}
        {dishModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center">
            <form onSubmit={saveDish} className="bg-white w-full max-w-md rounded-t-3xl p-5 max-h-[90vh] overflow-y-auto space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <h3 className="font-display text-base font-bold">{editingDish ? 'Edit Dish' : 'Add Dish'}</h3>
                <button type="button" onClick={() => setDishModalOpen(false)}><X className="w-5 h-5" /></button>
              </div>
              <input required placeholder="English Name*" value={dishForm.name} onChange={(e) => setDishForm({ ...dishForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-xl" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="मराठी नाव" value={dishForm.name_mr} onChange={(e) => setDishForm({ ...dishForm, name_mr: e.target.value })} className="px-3 py-2 border rounded-xl" />
                <input placeholder="हिंदी नाम" value={dishForm.name_hi} onChange={(e) => setDishForm({ ...dishForm, name_hi: e.target.value })} className="px-3 py-2 border rounded-xl" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select value={dishForm.category_id} onChange={(e) => setDishForm({ ...dishForm, category_id: e.target.value })} className="px-2 py-2 border rounded-xl">
                  {menuData.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input required type="number" placeholder="Price ₹" value={dishForm.price} onChange={(e) => setDishForm({ ...dishForm, price: e.target.value })} className="px-3 py-2 border rounded-xl" />
                <input required type="number" placeholder="Stock" value={dishForm.stock} onChange={(e) => setDishForm({ ...dishForm, stock: e.target.value })} className="px-3 py-2 border rounded-xl" />
              </div>
              <input value={dishForm.synonymsText} onChange={(e) => setDishForm({ ...dishForm, synonymsText: e.target.value })} placeholder="Synonyms (comma separated)" className="w-full px-3 py-2 border rounded-xl" />
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <span className="font-bold">Custom Attributes</span>
                  <button type="button" onClick={() => setDishForm({ ...dishForm, customAttrs: [...dishForm.customAttrs, { key: '', value: '' }] })} className="text-[#7A1E48] font-bold">+ Add</button>
                </div>
                {dishForm.customAttrs.map((a, idx) => (
                  <div key={idx} className="flex gap-1.5">
                    <input
                      placeholder="Key"
                      value={a.key}
                      onChange={(e) => {
                        const next = [...dishForm.customAttrs];
                        next[idx].key = e.target.value;
                        setDishForm({ ...dishForm, customAttrs: next });
                      }}
                      className="flex-1 px-2.5 py-1.5 border rounded-xl"
                    />
                    <input
                      placeholder="Value"
                      value={a.value}
                      onChange={(e) => {
                        const next = [...dishForm.customAttrs];
                        next[idx].value = e.target.value;
                        setDishForm({ ...dishForm, customAttrs: next });
                      }}
                      className="flex-1 px-2.5 py-1.5 border rounded-xl"
                    />
                  </div>
                ))}
              </div>
              <button type="submit" className="w-full py-3 rounded-full bg-[#7A1E48] text-white font-bold">
                Save Dish
              </button>
            </form>
          </div>
        )}

        {/* Paper Menu Digitizer Bottom Sheet */}
        {digitizeOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl p-5 max-h-[88vh] overflow-y-auto space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-display text-base font-bold flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#7A1E48]" /> Digitize Menu
                </span>
                <button onClick={() => setDigitizeOpen(false)}><X className="w-5 h-5" /></button>
              </div>
              <input type="file" accept="image/*" onChange={(e) => setDigitizeFile(e.target.files?.[0] || null)} />
              <textarea
                rows={4}
                value={digitizeText}
                onChange={(e) => setDigitizeText(e.target.value)}
                placeholder={"Kanda Poha - ₹60\nThalipeeth - ₹110"}
                className="w-full p-2.5 border rounded-xl"
              />
              <button onClick={runMenuDigitizer} disabled={digitizing} className="w-full py-2.5 rounded-full bg-[#1B2420] text-white font-bold">
                {digitizing ? 'Extracting…' : 'Extract Dishes'}
              </button>
              {extractedDishes.length > 0 && (
                <div className="space-y-2 border-t pt-2">
                  {extractedDishes.map((d, i) => (
                    <div key={i} className="flex justify-between bg-[#F7F8F6] p-2 rounded-xl">
                      <span>{d.name}</span>
                      <strong>₹{d.price}</strong>
                    </div>
                  ))}
                  <button onClick={publishExtractedDishes} className="w-full py-2.5 rounded-full bg-[#2F6B4F] text-white font-bold">
                    Publish All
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
