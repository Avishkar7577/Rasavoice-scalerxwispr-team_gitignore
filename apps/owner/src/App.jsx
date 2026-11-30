import React, { useCallback, useEffect, useState } from 'react';
import {
  Mic,
  MicOff,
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

export default function App() {
  const [activeTab, setActiveTab] = useState('overview'); // overview | lost-demand | menu | tables | orders
  const [lang, setLang] = useState('mr');
  const [menuData, setMenuData] = useState({ restaurant: null, categories: [], items: [], customization_groups: [] });
  const [analytics, setAnalytics] = useState({ summary: {}, dish_breakdown: [], lost_demand_events: [], recent_payments: [] });
  const [tables, setTables] = useState([]);
  const [orders, setOrders] = useState([]);
  const [highlightedDishId, setHighlightedDishId] = useState(null);
  const [toast, setToast] = useState(null);

  // Dish Create/Edit Bottom Sheet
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

  // Paper Menu Digitizer Bottom Sheet
  const [digitizeOpen, setDigitizeOpen] = useState(false);
  const [digitizeText, setDigitizeText] = useState('');
  const [digitizeFile, setDigitizeFile] = useState(null);
  const [extractedDishes, setExtractedDishes] = useState([]);
  const [digitizing, setDigitizing] = useState(false);

  // Table & QR State
  const [newTableNum, setNewTableNum] = useState('');
  const [newTableName, setNewTableName] = useState('');
  const [newTableCap, setNewTableCap] = useState(4);
  const [qrCards, setQrCards] = useState({});

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const fetchAll = useCallback(async () => {
    try {
      const [mRes, aRes, tRes, oRes] = await Promise.all([
        fetch(`${API_BASE}/api/menu`),
        fetch(`${API_BASE}/api/analytics`),
        fetch(`${API_BASE}/api/tables`),
        fetch(`${API_BASE}/api/orders`),
      ]);
      if (mRes.ok) setMenuData(await mRes.json());
      if (aRes.ok) setAnalytics(await aRes.json());
      if (tRes.ok) setTables(await tRes.json());
      if (oRes.ok) setOrders(await oRes.json());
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
      if (pair.key.trim() && pair.value.trim()) {
        attributes[pair.key.trim()] = pair.value.trim();
      }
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
      synonyms: dishForm.synonymsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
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
      body: JSON.stringify({ table_number: Number(newTableNum), name: newTableName || `Table ${newTableNum}`, capacity: Number(newTableCap) }),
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

  const sum = analytics.summary || {};
  const isVoiceActive = live.status === 'listening' || live.status === 'speaking';

  return (
    <div className="min-h-screen bg-slate-200/70 flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-slate-50 text-slate-900 shadow-2xl relative flex flex-col pb-20">
        {toast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white px-4 py-2 rounded-full shadow-lg text-xs font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            {toast}
          </div>
        )}

        {/* Compact Mobile Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-amber-400 flex items-center justify-center font-display text-lg font-bold shrink-0">
              R
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-sm font-bold text-slate-900 truncate">
                {menuData.restaurant?.name || 'Rasa & Spice'}
              </h1>
              <p className="text-[10px] font-bold text-[#C2410C]">OWNER POCKET ERP</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex bg-slate-100 rounded-xl p-0.5 border border-slate-200">
              {[
                { code: 'mr', label: 'मरा' },
                { code: 'hi', label: 'हिं' },
                { code: 'en', label: 'EN' },
              ].map((l) => (
                <button
                  key={l.code}
                  onClick={() => setLang(l.code)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                    lang === l.code ? 'bg-slate-900 text-white' : 'text-slate-600'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <button onClick={fetchAll} className="p-2 rounded-xl border border-slate-200 bg-white">
              <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
            </button>
          </div>
        </header>

        {/* Pure Voice ERP Card (No Conversation Log) */}
        <div className="px-4 pt-3">
          <div className="rounded-2xl bg-slate-900 text-white p-3.5 shadow-lg flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">Gemini Live Owner ERP</span>
              <p className="text-xs font-semibold text-slate-100">
                {live.status === 'speaking'
                  ? 'Answering…'
                  : live.status === 'listening'
                  ? 'Listening — ask sales, stock or prices'
                  : live.status === 'connecting'
                  ? 'Connecting…'
                  : 'Ask business metrics or update prices'}
              </p>
              <div className="flex items-center gap-1 h-2.5 pt-0.5">
                {[0.5, 0.9, 0.6, 1, 0.7, 0.8].map((m, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all ${isVoiceActive ? 'bg-amber-400' : 'bg-slate-700'}`}
                    style={{
                      height: isVoiceActive
                        ? `${Math.max(3, Math.round((live.status === 'speaking' ? 0.7 : live.micLevel + 0.25) * m * 12))}px`
                        : '3px',
                    }}
                  />
                ))}
              </div>
            </div>

            <button
              onClick={() => (isVoiceActive ? live.stop() : live.start({ withMic: true }))}
              className={`px-4 py-2.5 rounded-xl font-extrabold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer ${
                isVoiceActive ? 'bg-emerald-500 text-slate-950' : 'bg-[#EA580C] text-white'
              }`}
            >
              {isVoiceActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{isVoiceActive ? 'Stop' : 'Speak'}</span>
            </button>
          </div>

          {live.errorMsg && (
            <div className="mt-2 text-[11px] bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{live.errorMsg}</span>
            </div>
          )}
        </div>

        {/* TAB 1: PULSE (OVERVIEW) */}
        {activeTab === 'overview' && (
          <main className="px-4 pt-3 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Total Sales</span>
                <p className="text-xl font-extrabold text-slate-900 mt-0.5 flex items-center">
                  <IndianRupee className="w-4 h-4 text-[#C2410C]" />
                  {Number(sum.total_revenue || 0).toFixed(0)}
                </p>
                <span className="text-[11px] text-emerald-600 font-semibold">{sum.total_orders || 0} orders</span>
              </div>

              <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Collected</span>
                <p className="text-xl font-extrabold text-emerald-700 mt-0.5">₹{Number(sum.collected_revenue || 0).toFixed(0)}</p>
                <span className="text-[11px] text-slate-500">UPI & Cash</span>
              </div>

              <div className="bg-white rounded-2xl p-3.5 border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Active Tables</span>
                <p className="text-xl font-extrabold text-slate-900 mt-0.5">
                  {sum.occupied_tables || 0}/{sum.total_tables || 8}
                </p>
                <span className="text-[11px] text-amber-600 font-semibold">{sum.active_orders || 0} in kitchen</span>
              </div>

              <div
                onClick={() => setActiveTab('lost-demand')}
                className="bg-rose-50 rounded-2xl p-3.5 border border-rose-200 cursor-pointer"
              >
                <span className="text-[10px] font-bold text-rose-600 uppercase">Missed Demand</span>
                <p className="text-xl font-extrabold text-rose-700 mt-0.5">₹{Number(sum.lost_demand_revenue || 0).toFixed(0)}</p>
                <span className="text-[11px] text-rose-600 font-semibold">{sum.lost_demand_portions || 0} missed →</span>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-3">
              <h2 className="font-display text-sm font-bold">Sold vs. Unfulfilled Demand</h2>
              <div className="space-y-2.5">
                {(analytics.dish_breakdown || []).slice(0, 6).map((d) => {
                  const maxVal = Math.max(10, ...analytics.dish_breakdown.map((x) => x.sold_qty + x.lost_qty));
                  return (
                    <div key={d.dish_id} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-semibold">
                        <span className="truncate">{d.name}</span>
                        <span className="shrink-0">
                          <span className="text-emerald-700">{d.sold_qty} sold</span>
                          {d.lost_qty > 0 && <span className="text-rose-600 ml-1.5">+{d.lost_qty} missed</span>}
                        </span>
                      </div>
                      <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                        <div className="bg-emerald-500 h-full" style={{ width: `${(d.sold_qty / maxVal) * 100}%` }} />
                        <div className="bg-rose-500 h-full" style={{ width: `${(d.lost_qty / maxVal) * 100}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </main>
        )}

        {/* TAB 2: MISSED ₹ (LOST-DEMAND INTELLIGENCE) */}
        {activeTab === 'lost-demand' && (
          <main className="px-4 pt-3 space-y-3">
            <div className="bg-gradient-to-r from-rose-900 to-amber-900 text-white rounded-2xl p-4 flex justify-between items-center">
              <div>
                <h2 className="font-display text-base font-bold">Lost-Demand Insights</h2>
                <p className="text-[11px] text-rose-100">Unfulfilled portions due to stockouts</p>
              </div>
              <span className="text-xl font-extrabold">₹{Number(sum.lost_demand_revenue || 0).toFixed(0)}</span>
            </div>

            <div className="space-y-2.5">
              {(analytics.dish_breakdown || [])
                .filter((d) => d.lost_qty > 0 || d.current_stock <= 5)
                .map((d) => (
                  <div key={d.dish_id} className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-1.5">
                    <div className="flex justify-between items-start">
                      <h3 className="font-bold text-xs">{d.name}</h3>
                      <span className="text-xs font-extrabold text-rose-600">₹{d.lost_revenue} missed</span>
                    </div>
                    <div className="flex gap-3 text-[11px] text-slate-600">
                      <span>Sold: <strong className="text-emerald-700">{d.sold_qty}</strong></span>
                      <span>Missed: <strong className="text-rose-600">{d.lost_qty}</strong></span>
                      <span>Stock: <strong>{d.current_stock}</strong></span>
                    </div>
                    <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1">
                      Prep +{Math.max(10, d.lost_qty + 8)} portions before peak hours
                    </p>
                  </div>
                ))}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2">
              <h3 className="font-bold text-xs">Recent Shortage Events</h3>
              {(analytics.lost_demand_events || []).map((ev) => (
                <div key={ev.id} className="text-[11px] bg-slate-50 p-2.5 rounded-xl space-y-1">
                  <div>
                    <strong>Table {ev.table_number}:</strong> Wanted {ev.requested_qty} × {ev.dish_name} (only {ev.available_qty} left)
                  </div>
                  {ev.accepted_alternative_dish_name && (
                    <span className="inline-block px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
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
                className="py-2.5 rounded-xl bg-amber-100 text-[#C2410C] font-bold text-xs border border-amber-200 inline-flex items-center justify-center gap-1"
              >
                <Upload className="w-3.5 h-3.5" /> Digitize Menu
              </button>
              <button
                onClick={openCreateDish}
                className="py-2.5 rounded-xl bg-[#C2410C] text-white font-bold text-xs inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Dish
              </button>
            </div>

            <div className="space-y-2.5">
              {menuData.items.map((d) => (
                <div
                  key={d.id}
                  className={`bg-white rounded-2xl border p-3 space-y-2 ${
                    highlightedDishId === d.id ? 'border-[#C2410C] ring-2 ring-amber-300' : 'border-slate-200'
                  }`}
                >
                  <div className="flex gap-3">
                    <img src={`${API_BASE}${d.image_url}`} alt={d.name} className="w-14 h-14 rounded-xl object-cover shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-2">
                        <h3 className="font-bold text-xs truncate">{d.name}</h3>
                        <span className="font-extrabold text-xs text-[#C2410C]">₹{d.price}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 truncate">{d.name_mr}</p>
                      <p className={`text-[11px] font-bold ${d.stock <= 5 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        {d.stock} left
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-1 border-t border-slate-100">
                    <button onClick={() => openEditDish(d)} className="px-2.5 py-1 rounded-lg bg-slate-100 text-[11px] font-bold inline-flex items-center gap-1">
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                    <button onClick={() => deleteDish(d.id)} className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1">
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
            <form onSubmit={createTable} className="bg-white rounded-2xl border border-slate-200 p-3 grid grid-cols-3 gap-2">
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
              <button type="submit" className="rounded-xl bg-[#C2410C] text-white text-xs font-bold">
                + Add
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2.5">
              {tables.map((t) => {
                const qr = qrCards[t.table_number];
                return (
                  <div key={t.id} className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="font-bold text-xs">Table {t.table_number}</h3>
                        <p className="text-[10px] text-slate-500">{t.capacity} Seats</p>
                      </div>
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                          t.status === 'occupied' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>

                    {qr && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-2 text-center space-y-1">
                        <img src={qr.qr_data_url} alt="QR" className="w-24 h-24 mx-auto rounded bg-white p-0.5" />
                        <div className="flex justify-center gap-1">
                          <a href={qr.qr_data_url} download={`table-${t.table_number}-qr.png`} className="px-2 py-0.5 rounded bg-slate-900 text-white text-[9px] font-bold">
                            Save
                          </a>
                          <button onClick={() => window.print()} className="px-2 py-0.5 rounded bg-white border text-[9px] font-bold inline-flex items-center gap-0.5">
                            <Printer className="w-2.5 h-2.5" /> Print
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex gap-1">
                      <button
                        onClick={() => generateQr(t.table_number)}
                        className="flex-1 py-1.5 rounded-lg bg-slate-900 text-white text-[10px] font-bold"
                      >
                        {qr ? 'Refresh' : 'QR Code'}
                      </button>
                      {t.status !== 'available' && (
                        <button onClick={() => resetTable(t.table_number)} className="px-2 py-1.5 rounded-lg bg-slate-100 text-[10px] font-bold">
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

        {/* TAB 5: ORDERS & PAYMENTS */}
        {activeTab === 'orders' && (
          <main className="px-4 pt-3 space-y-3">
            <h2 className="font-display text-sm font-bold">Recent Orders</h2>
            <div className="space-y-2">
              {orders.map((o) => (
                <div key={o.id} className="bg-white rounded-2xl border border-slate-200 p-3 flex justify-between items-center text-xs">
                  <div className="min-w-0 pr-2">
                    <span className="font-bold">{o.id} • Table {o.table_number}</span>
                    <p className="text-[11px] text-slate-500 truncate">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-extrabold">₹{o.total}</span>
                    <span className="block text-[10px] uppercase font-bold text-[#C2410C]">{o.status}</span>
                  </div>
                </div>
              ))}
            </div>

            <h2 className="font-display text-sm font-bold pt-2">Payments</h2>
            <div className="space-y-2">
              {(analytics.recent_payments || []).map((p) => (
                <div key={p.id} className="bg-emerald-50/70 rounded-2xl border border-emerald-200 p-3 flex justify-between items-center text-xs">
                  <div>
                    <span className="font-bold">Table {p.table_number} • {p.payer_label}</span>
                    <p className="text-[10px] text-slate-500">{p.method.toUpperCase()} • {p.split_mode}</p>
                  </div>
                  <span className="font-extrabold text-emerald-700">₹{Number(p.amount).toFixed(2)}</span>
                </div>
              ))}
            </div>
          </main>
        )}

        {/* Mobile Bottom Tab Bar */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-2 grid grid-cols-5 gap-1">
          {[
            { id: 'overview', label: 'Pulse', icon: BarChart3 },
            { id: 'lost-demand', label: 'Missed ₹', icon: TrendingDown },
            { id: 'menu', label: 'Menu', icon: UtensilsCrossed },
            { id: 'tables', label: 'Tables', icon: QrCode },
            { id: 'orders', label: 'Orders', icon: Receipt },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[10px] font-bold ${
                  active ? 'text-[#C2410C] bg-amber-50' : 'text-slate-500'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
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
                  <button type="button" onClick={() => setDishForm({ ...dishForm, customAttrs: [...dishForm.customAttrs, { key: '', value: '' }] })} className="text-[#C2410C] font-bold">+ Add</button>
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
              <button type="submit" className="w-full py-3 rounded-xl bg-[#C2410C] text-white font-bold">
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
                  <Sparkles className="w-4 h-4 text-[#C2410C]" /> Digitize Menu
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
              <button onClick={runMenuDigitizer} disabled={digitizing} className="w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold">
                {digitizing ? 'Extracting…' : 'Extract Dishes'}
              </button>
              {extractedDishes.length > 0 && (
                <div className="space-y-2 border-t pt-2">
                  {extractedDishes.map((d, i) => (
                    <div key={i} className="flex justify-between bg-slate-50 p-2 rounded-xl">
                      <span>{d.name}</span>
                      <strong>₹{d.price}</strong>
                    </div>
                  ))}
                  <button onClick={publishExtractedDishes} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold">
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
