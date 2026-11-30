import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  ChefHat,
  Flame,
  CheckCircle2,
  MessageSquare,
  Bell,
  Plus,
  Minus,
  AlertTriangle,
  RefreshCw,
  Clock,
  X,
  Package,
} from 'lucide-react';
import { useGeminiLive } from './hooks/useGeminiLive';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

const LANG_OPTIONS = [
  { code: 'mr', label: 'मरा', speechCode: 'mr-IN' },
  { code: 'hi', label: 'हिं', speechCode: 'hi-IN' },
  { code: 'en', label: 'EN', speechCode: 'en-IN' },
];

export default function App() {
  const [lang, setLang] = useState('mr');
  const [activeTab, setActiveTab] = useState('tickets'); // tickets | stock | requests
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [orders, setOrders] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [serviceRequests, setServiceRequests] = useState([]);
  const [clarifications, setClarifications] = useState([]);
  const [highlightedOrderId, setHighlightedOrderId] = useState(null);
  const [highlightedDishId, setHighlightedDishId] = useState(null);
  const [askModalOrder, setAskModalOrder] = useState(null);
  const [clarifyText, setClarifyText] = useState('');
  const [statusFilter, setStatusFilter] = useState('active');

  const fetchAll = useCallback(async () => {
    try {
      const [oRes, mRes, srRes, cRes] = await Promise.all([
        fetch(`${API_BASE}/api/orders`),
        fetch(`${API_BASE}/api/menu`),
        fetch(`${API_BASE}/api/service-requests`),
        fetch(`${API_BASE}/api/clarifications`),
      ]);
      if (oRes.ok) setOrders(await oRes.json());
      if (mRes.ok) {
        const m = await mRes.json();
        setMenuItems(m.items || []);
      }
      if (srRes.ok) setServiceRequests(await srRes.json());
      if (cRes.ok) setClarifications(await cRes.json());
    } catch {}
  }, []);

  const live = useGeminiLive({
    role: 'kitchen',
    tableNumber: 0,
    lang,
    onUiAction: (action, payload) => {
      if (action === 'HIGHLIGHT_ORDER') {
        setHighlightedOrderId(payload.order_id);
        setActiveTab('tickets');
        fetchAll();
      } else if (action === 'HIGHLIGHT_DISH') {
        setHighlightedDishId(payload.dish_id);
        setActiveTab('stock');
        fetchAll();
      }
    },
  });

  const liveRef = useRef(live);
  liveRef.current = live;

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const itemDisplayName = useCallback(
    (item) => {
      if (lang === 'mr' && item.name_mr) return item.name_mr;
      if (lang === 'hi' && item.name_hi) return item.name_hi;
      return item.name;
    },
    [lang]
  );

  const buildOrderSpeechText = useCallback(
    (order) => {
      const parts = (order.items || []).map((it) => {
        const name = itemDisplayName(it);
        const customs = (it.customizations || [])
          .map((c) => (lang === 'mr' ? c.label_mr || c.label : lang === 'hi' ? c.label_hi || c.label : c.label))
          .join(', ');
        const instr =
          lang === 'mr'
            ? it.special_instructions_mr || it.special_instructions
            : lang === 'hi'
            ? it.special_instructions_hi || it.special_instructions
            : it.special_instructions;
        return `${it.quantity} ${name}${customs ? ` (${customs})` : ''}${instr ? `, ${instr}` : ''}`;
      });
      if (lang === 'mr') return `नवीन ऑर्डर! टेबल ${order.table_number}: ${parts.join(', ')}`;
      if (lang === 'hi') return `नया ऑर्डर! टेबल ${order.table_number}: ${parts.join(', ')}`;
      return `New order for Table ${order.table_number}: ${parts.join(', ')}`;
    },
    [itemDisplayName, lang]
  );

  const speakOrderAnnouncement = useCallback(
    (text) => {
      if (!ttsEnabled) return;
      const sentToGemini = liveRef.current.announce(text);
      if (!sentToGemini && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          const lcfg = LANG_OPTIONS.find((l) => l.code === lang);
          utter.lang = lcfg?.speechCode || 'mr-IN';
          utter.rate = 0.96;
          window.speechSynthesis.speak(utter);
        } catch {}
      }
    },
    [lang, ttsEnabled]
  );

  useEffect(() => {
    const ws = new WebSocket(`${WS_URL}?role=kitchen`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'ORDER_CREATED') {
          fetchAll();
          speakOrderAnnouncement(buildOrderSpeechText(msg.payload));
          setHighlightedOrderId(msg.payload?.id);
        } else if (
          msg.type === 'ORDER_STATUS_UPDATED' ||
          msg.type === 'STOCK_UPDATED' ||
          msg.type === 'MENU_UPDATED' ||
          msg.type === 'SERVICE_REQUEST_CREATED' ||
          msg.type === 'SERVICE_REQUEST_UPDATED' ||
          msg.type === 'CLARIFICATION_REPLIED'
        ) {
          fetchAll();
          if (msg.type === 'SERVICE_REQUEST_CREATED') {
            const sr = msg.payload;
            const srText =
              lang === 'mr'
                ? `टेबल ${sr.table_number}: ${sr.message_mr || sr.message}`
                : lang === 'hi'
                ? `टेबल ${sr.table_number}: ${sr.message_hi || sr.message}`
                : `Table ${sr.table_number}: ${sr.message}`;
            speakOrderAnnouncement(srText);
          }
        }
      } catch {}
    };
    return () => ws.close();
  }, [fetchAll, buildOrderSpeechText, speakOrderAnnouncement, lang]);

  const updateOrderStatus = async (orderId, status) => {
    const res = await fetch(`${API_BASE}/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) fetchAll();
  };

  const adjustStock = async (dishId, mode, quantity) => {
    const res = await fetch(`${API_BASE}/api/menu/items/${dishId}/stock`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, quantity }),
    });
    if (res.ok) fetchAll();
  };

  const completeServiceRequest = async (id) => {
    const res = await fetch(`${API_BASE}/api/service-requests/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    if (res.ok) fetchAll();
  };

  const sendClarification = async () => {
    if (!askModalOrder || !clarifyText.trim()) return;
    const res = await fetch(`${API_BASE}/api/orders/${askModalOrder.id}/clarifications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: clarifyText.trim(), lang, table_number: askModalOrder.table_number }),
    });
    if (res.ok) {
      setClarifyText('');
      setAskModalOrder(null);
      fetchAll();
    }
  };

  const visibleOrders = useMemo(() => {
    if (statusFilter === 'all') return orders;
    return orders.filter((o) => !['served', 'cancelled'].includes(o.status));
  }, [orders, statusFilter]);

  const pendingServiceRequests = serviceRequests.filter((s) => s.status !== 'completed');
  const isVoiceActive = live.status === 'listening' || live.status === 'speaking';

  return (
    <div className="min-h-screen bg-slate-900 flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-slate-950 text-slate-100 shadow-2xl relative flex flex-col pb-20">
        {/* Compact Mobile Top Header */}
        <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
              <ChefHat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold text-white">Kitchen Live</h1>
              <p className="text-[10px] text-emerald-400 font-bold">REAL-TIME SYNC</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex bg-slate-800 rounded-xl p-0.5 border border-slate-700">
              {LANG_OPTIONS.map((l) => (
                <button
                  key={l.code}
                  onClick={() => setLang(l.code)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                    lang === l.code ? 'bg-amber-500 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => setTtsEnabled((v) => !v)}
              className={`p-2 rounded-xl border ${
                ttsEnabled
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
              title="Toggle Voice Alerts"
            >
              {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={fetchAll}
              className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Hands-Free Kitchen Voice Control Card (Pure Voice, No Conversation Log) */}
        <div className="px-4 pt-3">
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-3.5 flex items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-extrabold text-amber-400 uppercase tracking-wide">Gemini Live Kitchen</p>
              <p className="text-xs text-slate-200 font-semibold">
                {live.status === 'speaking'
                  ? 'Announcing…'
                  : live.status === 'listening'
                  ? 'Listening for stock / order command…'
                  : live.status === 'connecting'
                  ? 'Connecting…'
                  : 'Tap Mic for hands-free ops'}
              </p>
              <div className="flex items-center gap-1 h-2.5 pt-0.5">
                {[0.4, 0.8, 0.5, 1, 0.6, 0.9].map((m, idx) => (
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
                isVoiceActive ? 'bg-emerald-500 text-slate-950' : 'bg-amber-500 text-slate-950'
              }`}
            >
              {isVoiceActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{isVoiceActive ? 'Stop' : 'Speak'}</span>
            </button>
          </div>

          {live.errorMsg && (
            <div className="mt-2 text-[11px] bg-rose-500/15 border border-rose-500/30 text-rose-200 rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{live.errorMsg}</span>
            </div>
          )}
        </div>

        {/* TAB 1: TICKETS */}
        {activeTab === 'tickets' && (
          <main className="px-4 pt-3 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-400" />
                Orders ({visibleOrders.length})
              </h2>
              <div className="flex gap-1 bg-slate-900 p-0.5 rounded-lg border border-slate-800">
                {['active', 'all'].map((f) => (
                  <button
                    key={f}
                    onClick={() => setStatusFilter(f)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold capitalize ${
                      statusFilter === f ? 'bg-slate-700 text-white' : 'text-slate-400'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {visibleOrders.map((order) => {
                const orderClarifications = clarifications.filter((c) => c.order_id === order.id);
                const isHighlighted = highlightedOrderId === order.id;

                return (
                  <div
                    key={order.id}
                    className={`rounded-2xl bg-slate-900 border-2 p-3.5 space-y-2.5 ${
                      isHighlighted
                        ? 'border-amber-400'
                        : order.status === 'pending'
                        ? 'border-rose-500/70'
                        : order.status === 'preparing'
                        ? 'border-amber-500/60'
                        : order.status === 'ready'
                        ? 'border-emerald-500/70'
                        : 'border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-lg bg-amber-500 text-slate-950 font-extrabold text-xs">
                          Table {order.table_number}
                        </span>
                        <span className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => speakOrderAnnouncement(buildOrderSpeechText(order))}
                          className="p-1.5 rounded-lg bg-slate-800 text-amber-400"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-2 py-0.5 rounded-md bg-slate-800 text-[10px] font-extrabold uppercase text-amber-300">
                          {order.status}
                        </span>
                      </div>
                    </div>

                    <div className="bg-slate-950/70 rounded-xl p-2.5 space-y-1.5 border border-slate-800">
                      {order.items.map((it, idx) => (
                        <div key={idx} className="text-xs border-b border-slate-800/80 last:border-0 pb-1.5 last:pb-0">
                          <div className="font-bold text-white">
                            <span className="text-amber-400 mr-1">{it.quantity}×</span>
                            {itemDisplayName(it)}
                          </div>
                          {it.customizations?.length > 0 && (
                            <p className="text-[11px] text-amber-300">
                              {it.customizations
                                .map((c) => (lang === 'mr' ? c.label_mr || c.label : lang === 'hi' ? c.label_hi || c.label : c.label))
                                .join(' • ')}
                            </p>
                          )}
                          {(it.special_instructions || it.special_instructions_mr) && (
                            <p className="text-[11px] text-rose-300 font-semibold">
                              Note:{' '}
                              {lang === 'mr'
                                ? it.special_instructions_mr || it.special_instructions
                                : lang === 'hi'
                                ? it.special_instructions_hi || it.special_instructions
                                : it.special_instructions}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    {orderClarifications.length > 0 && (
                      <div className="bg-slate-800/70 rounded-xl p-2 text-[11px] space-y-1">
                        {orderClarifications.map((c) => (
                          <div key={c.id}>
                            <p className="text-amber-300">
                              Q: {lang === 'mr' ? c.question_mr : lang === 'hi' ? c.question_hi : c.question_en}
                            </p>
                            {c.status === 'answered' && (
                              <p className="text-emerald-300 font-semibold">
                                Guest: {lang === 'mr' ? c.reply_mr : lang === 'hi' ? c.reply_hi : c.reply_en}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2">
                      {order.status === 'pending' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'accepted')}
                          className="flex-1 py-2 rounded-xl bg-sky-500 text-slate-950 font-bold text-xs"
                        >
                          Accept
                        </button>
                      )}
                      {(order.status === 'pending' || order.status === 'accepted') && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'preparing')}
                          className="flex-1 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs"
                        >
                          Preparing
                        </button>
                      )}
                      {order.status === 'preparing' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'ready')}
                          className="flex-1 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs"
                        >
                          Mark Ready
                        </button>
                      )}
                      {order.status === 'ready' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'served')}
                          className="flex-1 py-2 rounded-xl bg-slate-700 text-white font-bold text-xs"
                        >
                          Mark Served
                        </button>
                      )}
                      <button
                        onClick={() => setAskModalOrder(order)}
                        className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-amber-400" /> Ask
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </main>
        )}

        {/* TAB 2: STOCK */}
        {activeTab === 'stock' && (
          <main className="px-4 pt-3 space-y-2.5">
            <h2 className="text-sm font-extrabold">Portion Stock Control</h2>
            {menuItems.map((dish) => {
              const isOut = dish.stock <= 0;
              const isLow = dish.stock <= 5;
              return (
                <div
                  key={dish.id}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-2 ${
                    highlightedDishId === dish.id
                      ? 'border-amber-400 bg-amber-500/10'
                      : isOut
                      ? 'border-rose-500/40 bg-rose-950/20'
                      : isLow
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-slate-800 bg-slate-900'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{itemDisplayName(dish)}</p>
                    <p className={`text-[11px] font-semibold ${isOut ? 'text-rose-400' : isLow ? 'text-amber-400' : 'text-emerald-400'}`}>
                      {isOut ? 'SOLD OUT' : `${dish.stock} portions left`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => adjustStock(dish.id, 'add', -1)} className="p-2 rounded-xl bg-slate-800">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => adjustStock(dish.id, 'add', 5)}
                      className="px-2.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 text-xs font-bold"
                    >
                      +5
                    </button>
                    <button
                      onClick={() => adjustStock(dish.id, 'sold_out', 0)}
                      className="px-2.5 py-2 rounded-xl bg-rose-500/20 text-rose-300 text-xs font-bold"
                    >
                      Out
                    </button>
                  </div>
                </div>
              );
            })}
          </main>
        )}

        {/* TAB 3: REQUESTS */}
        {activeTab === 'requests' && (
          <main className="px-4 pt-3 space-y-2.5">
            <h2 className="text-sm font-extrabold">Table Service Requests</h2>
            {pendingServiceRequests.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
                All table service requests cleared.
              </div>
            ) : (
              pendingServiceRequests.map((sr) => (
                <div key={sr.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold text-amber-400">
                      Table {sr.table_number} • {sr.type.toUpperCase()}
                    </span>
                    <p className="text-xs text-slate-200 mt-0.5">
                      {lang === 'mr' ? sr.message_mr || sr.message : lang === 'hi' ? sr.message_hi || sr.message : sr.message}
                    </p>
                  </div>
                  <button
                    onClick={() => completeServiceRequest(sr.id)}
                    className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Done
                  </button>
                </div>
              ))
            )}
          </main>
        )}

        {/* Mobile Bottom Tab Bar */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-slate-900/95 backdrop-blur-md border-t border-slate-800 px-4 py-2 grid grid-cols-3 gap-2">
          {[
            { id: 'tickets', label: `Tickets (${visibleOrders.length})`, icon: Flame },
            { id: 'stock', label: 'Stock', icon: Package },
            { id: 'requests', label: `Alerts (${pendingServiceRequests.length})`, icon: Bell },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[11px] font-bold ${
                  active ? 'text-amber-400 bg-slate-800' : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Ask Customer Bottom Sheet */}
        {askModalOrder && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-end justify-center">
            <div className="bg-slate-900 border-t border-slate-700 w-full max-w-md rounded-t-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm">Ask Table {askModalOrder.table_number}</h3>
                <button onClick={() => setAskModalOrder(null)}><X className="w-5 h-5" /></button>
              </div>
              <textarea
                rows={3}
                value={clarifyText}
                onChange={(e) => setClarifyText(e.target.value)}
                placeholder="उदा. पाव ऐवजी भाकरी चालेल का?"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white"
              />
              <button
                onClick={sendClarification}
                className="w-full py-3 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs"
              >
                Send Question to Guest
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
