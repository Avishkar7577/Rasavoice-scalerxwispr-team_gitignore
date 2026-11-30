import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Square,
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

const NEXT_STATUS = {
  pending: { to: 'accepted', label: 'Accept', color: 'bg-[#7A1E48] text-white' },
  accepted: { to: 'preparing', label: 'Start Cooking', color: 'bg-[#E3A01B] text-[#1B2420]' },
  preparing: { to: 'ready', label: 'Mark Ready', color: 'bg-[#2F6B4F] text-white' },
  ready: { to: 'served', label: 'Served', color: 'bg-[#1B2420] text-white' },
};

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
  const [voiceKeySet, setVoiceKeySet] = useState(true);
  const [, setClockTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setClockTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      const [oRes, mRes, srRes, cRes, hRes] = await Promise.all([
        fetch(`${API_BASE}/api/orders`),
        fetch(`${API_BASE}/api/menu`),
        fetch(`${API_BASE}/api/service-requests`),
        fetch(`${API_BASE}/api/clarifications`),
        fetch(`${API_BASE}/api/health`),
      ]);
      if (oRes.ok) setOrders(await oRes.json());
      if (mRes.ok) {
        const m = await mRes.json();
        setMenuItems(m.items || []);
      }
      if (srRes.ok) setServiceRequests(await srRes.json());
      if (cRes.ok) setClarifications(await cRes.json());
      if (hRes.ok) {
        const h = await hRes.json();
        setVoiceKeySet(Boolean(h.gemini_live_configured));
      }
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
      } else if (action === 'KITCHEN_TAB' && payload.tab) {
        setActiveTab(payload.tab);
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
    (order, forceLang = lang) => {
      const parts = (order.items || []).map((it) => {
        const name =
          forceLang === 'mr' && it.name_mr
            ? it.name_mr
            : forceLang === 'hi' && it.name_hi
            ? it.name_hi
            : it.name;
        const customs = (it.customizations || [])
          .map((c) => (forceLang === 'mr' ? c.label_mr || c.label : forceLang === 'hi' ? c.label_hi || c.label : c.label))
          .join(', ');
        const instr =
          forceLang === 'mr'
            ? it.special_instructions_mr || it.special_instructions
            : forceLang === 'hi'
            ? it.special_instructions_hi || it.special_instructions
            : it.special_instructions;
        return `${it.quantity} ${name}${customs ? `, ${customs}` : ''}${instr ? `, ${instr}` : ''}`;
      });
      if (forceLang === 'mr') return `नवीन ऑर्डर, टेबल ${order.table_number}, ${parts.join(', ')}`;
      if (forceLang === 'hi') return `नया ऑर्डर, टेबल ${order.table_number}, ${parts.join(', ')}`;
      return `New order for Table ${order.table_number}, ${parts.join(', ')}`;
    },
    [lang]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', onVoices);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', onVoices);
  }, []);

  const speakOrderAnnouncement = useCallback(
    (text, fallbackEnText = '') => {
      if (!ttsEnabled) return;
      const cleanText = String(text || '').replace(/[!?:;]+/g, ', ');
      const sentToGemini = liveRef.current.announce(cleanText);
      if (!sentToGemini && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const voices = window.speechSynthesis.getVoices() || [];
          const findVoice = (prefix) =>
            voices.find((v) => v.lang?.toLowerCase().startsWith(prefix)) || null;

          let chosenVoice = findVoice(lang);
          let speakStr = cleanText;
          let utterLang = LANG_OPTIONS.find((l) => l.code === lang)?.speechCode || 'en-IN';

          // Many OS/Chrome installs lack a standalone mr-IN system voice; use hi-IN Devanagari voice (or EN fallback) instead of reading punctuation
          if (lang === 'mr' && !chosenVoice) {
            const hiVoice = findVoice('hi');
            if (hiVoice) {
              chosenVoice = hiVoice;
              utterLang = hiVoice.lang;
            } else if (fallbackEnText) {
              chosenVoice = findVoice('en-in') || findVoice('en');
              utterLang = chosenVoice?.lang || 'en-IN';
              speakStr = String(fallbackEnText).replace(/[!?:;]+/g, ', ');
            }
          } else if (chosenVoice) {
            utterLang = chosenVoice.lang;
          }

          const utter = new SpeechSynthesisUtterance(speakStr);
          if (chosenVoice) utter.voice = chosenVoice;
          utter.lang = utterLang;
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
        if (msg.type === 'ORDER_CREATED' || msg.type === 'ORDER_UPDATED') {
          fetchAll();
          const speechPayload =
            msg.type === 'ORDER_UPDATED' && Array.isArray(msg.payload?.newly_added_items)
              ? { ...msg.payload, items: msg.payload.newly_added_items }
              : msg.payload;
          speakOrderAnnouncement(buildOrderSpeechText(speechPayload), buildOrderSpeechText(speechPayload, 'en'));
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
                ? `टेबल ${sr.table_number}, ${sr.message_mr || sr.message}`
                : lang === 'hi'
                ? `टेबल ${sr.table_number}, ${sr.message_hi || sr.message}`
                : `Table ${sr.table_number}, ${sr.message}`;
            speakOrderAnnouncement(srText, `Table ${sr.table_number}, ${sr.message}`);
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
  const isVoiceActive = live.status === 'listening' || live.status === 'speaking' || live.status === 'connecting';

  return (
    <div className="min-h-screen bg-[#C3CBC5] flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-[#EEF1EE] text-[#1B2420] shadow-2xl relative flex flex-col pb-24">
        {/* Ink Kitchen Header */}
        <header className="sticky top-0 z-30 bg-[#1B2420] text-white px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#E3A01B] text-[#1B2420] flex items-center justify-center shrink-0">
              <ChefHat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold leading-tight">Kitchen Live</h1>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2F6B4F] bg-[#DDEEE4] px-2 py-0.5 rounded-full">
                ● LIVE KOT
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex bg-white/10 rounded-full p-0.5">
              {LANG_OPTIONS.map((l) => (
                <button
                  key={l.code}
                  onClick={() => setLang(l.code)}
                  className={`px-2 py-1 rounded-full text-[11px] font-bold ${
                    lang === l.code ? 'bg-[#E3A01B] text-[#1B2420]' : 'text-white/80'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => setTtsEnabled((v) => !v)}
              className={`p-2 rounded-full ${ttsEnabled ? 'bg-[#2F6B4F] text-white' : 'bg-white/10 text-white/60'}`}
              title="Toggle Voice Alerts"
            >
              {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button onClick={fetchAll} className="p-2 rounded-full bg-white/10 text-white" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Hands-Free Kitchen Voice Card with Haldi Mic Rings */}
        <section className="px-4 pt-3 pb-1 flex flex-col items-center">
          <div className="w-full bg-white rounded-3xl border border-[#C3CBC5] p-3.5 flex items-center justify-between gap-3 shadow-xs">
            <div className="space-y-0.5 min-w-0">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#7A1E48]">Hands-Free Kitchen Voice</span>
              <p className="font-display text-sm font-bold text-[#1B2420]">
                {live.status === 'connecting'
                  ? 'Connecting…'
                  : live.status === 'speaking'
                  ? 'Speaking…'
                  : live.status === 'listening'
                  ? 'Listening — speak Marathi, हिंदी or EN'
                  : 'Tap Mic for voice stock & KOT'}
              </p>
              <p className="text-[11px] text-[#4A5650]">“फक्त ३ मिसळ उरल्या” • “Table 5 ready”</p>
              {!voiceKeySet && <p className="text-[10px] font-bold text-[#B87D0C]">GEMINI_API_KEY not set — tap controls active</p>}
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
            <div className="mt-2 w-full text-[11px] bg-[#F8DEDA] border border-[#C2372B]/30 text-[#9E2A20] rounded-xl px-3 py-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{live.errorMsg}</span>
            </div>
          )}
        </section>

        {/* TAB 1: KOT TICKETS */}
        {activeTab === 'tickets' && (
          <main className="px-4 pt-3 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-[#7A1E48]" />
                KOT Queue ({visibleOrders.length})
              </h2>
              <div className="flex gap-1 bg-white p-0.5 rounded-full border border-[#C3CBC5]">
                {['active', 'all'].map((f) => (
                  <button
                    key={f}
                    onClick={() => setStatusFilter(f)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold capitalize ${
                      statusFilter === f ? 'bg-[#1B2420] text-white' : 'text-[#4A5650]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-5">
              {visibleOrders.map((order) => {
                const orderClarifications = clarifications.filter((c) => c.order_id === order.id);
                const isHighlighted = highlightedOrderId === order.id;
                const mins = Math.max(0, Math.round((Date.now() - new Date(order.created_at).getTime()) / 60000));
                const next = NEXT_STATUS[order.status];

                return (
                  <article
                    key={order.id}
                    className={`kot px-4 py-4 shadow-md space-y-3 ${
                      isHighlighted || order.status === 'pending' ? 'ring-2 ring-[#7A1E48]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-display text-2xl font-extrabold leading-none text-[#1B2420]">
                          T{order.table_number}
                        </p>
                        <p className="text-[11px] text-[#4A5650] mt-0.5">
                          {order.id} • Guest: <strong className="uppercase">{order.customer_lang}</strong>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => speakOrderAnnouncement(buildOrderSpeechText(order), buildOrderSpeechText(order, 'en'))}
                          className="p-1.5 rounded-full bg-[#EEF1EE] text-[#7A1E48]"
                          title="Speak KOT aloud"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                            mins >= 20
                              ? 'bg-[#F8DEDA] text-[#9E2A20]'
                              : mins >= 10
                              ? 'bg-[#FCEFC9] text-[#B87D0C]'
                              : 'bg-[#EEF1EE] text-[#4A5650]'
                          }`}
                        >
                          {mins}m
                        </span>
                      </div>
                    </div>

                    <ul className="border-t border-dashed border-[#C3CBC5] pt-2.5 space-y-2">
                      {order.items.map((it, idx) => (
                        <li key={idx} className="text-sm">
                          <p className="font-bold text-[#1B2420]">
                            <span className="text-[#7A1E48] mr-1.5">{it.quantity} ×</span>
                            {itemDisplayName(it)}
                          </p>
                          {it.customizations?.length > 0 && (
                            <p className="pl-6 text-xs text-[#7A1E48] font-medium">
                              {it.customizations
                                .map((c) => (lang === 'mr' ? c.label_mr || c.label : lang === 'hi' ? c.label_hi || c.label : c.label))
                                .join(' · ')}
                            </p>
                          )}
                          {(it.special_instructions || it.special_instructions_mr) && (
                            <p className="pl-6 text-xs text-[#C2372B] italic font-semibold">
                              “{lang === 'mr'
                                ? it.special_instructions_mr || it.special_instructions
                                : lang === 'hi'
                                ? it.special_instructions_hi || it.special_instructions
                                : it.special_instructions}”
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>

                    {orderClarifications.length > 0 && (
                      <div className="bg-[#FCEFC9]/60 rounded-xl p-2 text-[11px] space-y-1">
                        {orderClarifications.map((c) => (
                          <div key={c.id}>
                            <p className="text-[#3A0C22]">
                              Q: {lang === 'mr' ? c.question_mr : lang === 'hi' ? c.question_hi : c.question_en}
                            </p>
                            {c.status === 'answered' && (
                              <p className="text-[#245540] font-bold">
                                Guest: {lang === 'mr' ? c.reply_mr : lang === 'hi' ? c.reply_hi : c.reply_en}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2 pt-1">
                      {next && (
                        <button
                          onClick={() => updateOrderStatus(order.id, next.to)}
                          className={`flex-1 py-2.5 rounded-full font-bold text-xs shadow-xs ${next.color}`}
                        >
                          {next.label}
                        </button>
                      )}
                      {order.status === 'accepted' && (
                        <button
                          onClick={() => updateOrderStatus(order.id, 'ready')}
                          className="px-3 py-2.5 rounded-full bg-[#DDEEE4] text-[#245540] font-bold text-xs"
                        >
                          Ready Now
                        </button>
                      )}
                      <button
                        onClick={() => setAskModalOrder(order)}
                        className="px-3.5 py-2.5 rounded-full bg-[#EEF1EE] text-[#1B2420] text-xs font-bold inline-flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#7A1E48]" /> Ask
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </main>
        )}

        {/* TAB 2: PORTION STOCK */}
        {activeTab === 'stock' && (
          <main className="px-4 pt-3 space-y-2.5">
            <h2 className="font-display text-base font-bold">Portion Availability</h2>
            {menuItems.map((dish) => {
              const isOut = dish.stock <= 0;
              const isLow = dish.stock <= 5;
              return (
                <div
                  key={dish.id}
                  className={`p-3 rounded-2xl bg-white border flex items-center justify-between gap-2 ${
                    highlightedDishId === dish.id
                      ? 'border-[#E3A01B] ring-2 ring-[#E3A01B]/40'
                      : isOut
                      ? 'border-[#C2372B]/50'
                      : isLow
                      ? 'border-[#E3A01B]'
                      : 'border-[#DDE2DE]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1B2420] truncate">{itemDisplayName(dish)}</p>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold mt-0.5 ${
                        isOut
                          ? 'bg-[#F8DEDA] text-[#9E2A20]'
                          : isLow
                          ? 'bg-[#FCEFC9] text-[#B87D0C]'
                          : 'bg-[#DDEEE4] text-[#245540]'
                      }`}
                    >
                      {isOut ? 'SOLD OUT' : `${dish.stock} left`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button onClick={() => adjustStock(dish.id, 'add', -1)} className="p-2 rounded-full bg-[#EEF1EE]">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => adjustStock(dish.id, 'add', 5)}
                      className="px-3 py-1.5 rounded-full bg-[#DDEEE4] text-[#245540] text-xs font-bold"
                    >
                      +5
                    </button>
                    <button
                      onClick={() => adjustStock(dish.id, 'sold_out', 0)}
                      className="px-3 py-1.5 rounded-full bg-[#F8DEDA] text-[#9E2A20] text-xs font-bold"
                    >
                      Out
                    </button>
                  </div>
                </div>
              );
            })}
          </main>
        )}

        {/* TAB 3: TABLE REQUESTS */}
        {activeTab === 'requests' && (
          <main className="px-4 pt-3 space-y-2.5">
            <h2 className="font-display text-base font-bold">Table Requests</h2>
            {pendingServiceRequests.length === 0 ? (
              <div className="bg-white border border-[#DDE2DE] rounded-2xl p-8 text-center text-xs text-[#7D8A82]">
                All table service requests cleared.
              </div>
            ) : (
              pendingServiceRequests.map((sr) => (
                <div key={sr.id} className="bg-[#FCEFC9] border border-[#E3A01B] rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-extrabold text-[#7A1E48]">
                      Table {sr.table_number} · {sr.type.toUpperCase()}
                    </span>
                    <p className="text-xs text-[#1B2420] font-semibold mt-0.5">
                      {lang === 'mr' ? sr.message_mr || sr.message : lang === 'hi' ? sr.message_hi || sr.message : sr.message}
                    </p>
                  </div>
                  <button
                    onClick={() => completeServiceRequest(sr.id)}
                    className="px-3.5 py-2 rounded-full bg-[#2F6B4F] text-white text-xs font-bold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Done
                  </button>
                </div>
              ))
            )}
          </main>
        )}

        {/* Mobile Bottom Tab Bar */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-white/95 backdrop-blur-md border-t border-[#DDE2DE] px-4 py-2 grid grid-cols-3 gap-2">
          {[
            { id: 'tickets', label: `KOT (${visibleOrders.length})`, icon: Flame },
            { id: 'stock', label: 'Stock', icon: Package },
            { id: 'requests', label: `Requests (${pendingServiceRequests.length})`, icon: Bell },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 rounded-2xl flex flex-col items-center gap-0.5 text-[11px] font-bold ${
                  active ? 'text-[#7A1E48] bg-[#FBEFF4]' : 'text-[#4A5650]'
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
          <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-bold text-base">Ask Table {askModalOrder.table_number}</h3>
                <button onClick={() => setAskModalOrder(null)}><X className="w-5 h-5" /></button>
              </div>
              <textarea
                rows={3}
                value={clarifyText}
                onChange={(e) => setClarifyText(e.target.value)}
                placeholder="उदा. पाव ऐवजी भाकरी चालेल का?"
                className="w-full bg-[#F7F8F6] border border-[#C3CBC5] rounded-xl p-3 text-xs"
              />
              <button
                onClick={sendClarification}
                className="w-full py-3 rounded-full bg-[#7A1E48] text-white font-bold text-xs"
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
