import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Mic,
  Square,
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
  QrCode,
  Home,
  Camera,
  ChevronDown,
} from 'lucide-react';
import { useGeminiLive } from './hooks/useGeminiLive';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:4000';
const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

const VOICE_LANG_OPTIONS = [
  { code: 'en', label: 'English (India)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'mr', label: 'मराठी (Marathi)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'gu', label: 'ગુજરાતી (Gujarati)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
];

const SPICE_BADGE = {
  none: { label: 'No Spice', color: 'bg-[#EEF1EE] text-[#4A5650]' },
  mild: { label: 'Mild', color: 'bg-[#DDEEE4] text-[#245540]' },
  medium: { label: 'Medium', color: 'bg-[#FCEFC9] text-[#B87D0C]' },
  spicy: { label: 'Spicy', color: 'bg-[#F8DEDA] text-[#9E2A20]' },
};

function hasUrlTable() {
  const params = new URLSearchParams(window.location.search);
  const t = Number(params.get('table'));
  return Number.isFinite(t) && t > 0 ? t : null;
}

function getInitialTable() {
  return hasUrlTable() || 4;
}

function extractTableFromQr(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return null;
  try {
    const parsed = new URL(txt, window.location.origin);
    const t = Number(parsed.searchParams.get('table'));
    if (Number.isFinite(t) && t > 0) return t;
  } catch {}
  const match = txt.match(/(?:table[=\s:#-]*|^)(\d{1,3})$/i);
  if (match) {
    const t = Number(match[1]);
    if (Number.isFinite(t) && t > 0) return t;
  }
  return null;
}

function makeTableSessionId(tableNum) {
  return `sess-t${tableNum}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function getStoredSessionId(tableNum) {
  try {
    const key = `rasavoice_sid_t${tableNum}`;
    let sid = localStorage.getItem(key);
    if (!sid) {
      sid = makeTableSessionId(tableNum);
      localStorage.setItem(key, sid);
    }
    return sid;
  } catch {
    return makeTableSessionId(tableNum);
  }
}

export default function App() {
  const [tableSelected, setTableSelected] = useState(() => hasUrlTable() !== null);
  const [tableNumber, setTableNumber] = useState(getInitialTable);
  const [clientSessionId, setClientSessionId] = useState(() => getStoredSessionId(getInitialTable()));
  const [occupiedByOther, setOccupiedByOther] = useState(false);
  const [availableTables, setAvailableTables] = useState([]);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [manualTableInput, setManualTableInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const [settledBanner, setSettledBanner] = useState(false);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const scanStreamRef = useRef(null);
  const scanRafRef = useRef(null);
  const [lang, setLang] = useState('en');
  const [activeNav, setActiveNav] = useState('menu');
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
  const [phonepeTxn, setPhonepeTxn] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('phonepe_txn') || '';
    } catch {
      return '';
    }
  });
  const [verifyingPhonePe, setVerifyingPhonePe] = useState(false);
  const [phonepeSession, setPhonepeSession] = useState(null);

  const [shortageAlert, setShortageAlert] = useState(null);
  const [toast, setToast] = useState(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [voiceKeySet, setVoiceKeySet] = useState(true);
  const skipNextCartPersistRef = useRef(true);

  const rotateSessionId = useCallback((tn) => {
    const fresh = makeTableSessionId(tn);
    try {
      localStorage.setItem(`rasavoice_sid_t${tn}`, fresh);
    } catch {}
    setClientSessionId(fresh);
    return fresh;
  }, []);

  const stopScanner = useCallback(() => {
    if (scanRafRef.current) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (scanStreamRef.current) {
      scanStreamRef.current.getTracks().forEach((t) => t.stop());
      scanStreamRef.current = null;
    }
    setScannerOpen(false);
  }, []);

  const fetchTablesList = useCallback(async () => {
    try {
      const [tRes, hRes] = await Promise.all([fetch(`${API_BASE}/api/tables`), fetch(`${API_BASE}/api/health`)]);
      if (tRes.ok) setAvailableTables(await tRes.json());
      if (hRes.ok) {
        const h = await hRes.json();
        setVoiceKeySet(Boolean(h.gemini_live_configured));
      }
    } catch {}
  }, []);

  const enterTable = useCallback(
    (tn) => {
      const num = Number(tn);
      if (!Number.isFinite(num) || num <= 0) return;
      stopScanner();
      setTablePickerOpen(false);
      setSettledBanner(false);
      setActiveNav('menu');
      setRecommendationBox(null);
      setTableNumber(num);
      setClientSessionId(getStoredSessionId(num));
      setTableSelected(true);
      try {
        window.history.replaceState({}, '', `?table=${num}`);
      } catch {}
    },
    [stopScanner]
  );

  const showToast = useCallback((msg, tone = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 3200);
  }, []);

  const dishDisplayName = useCallback((d) => d?.name || '', []);

  const fetchMenuAndState = useCallback(async () => {
    try {
      const [mRes, oRes, cRes, cartRes] = await Promise.all([
        fetch(`${API_BASE}/api/menu`),
        fetch(`${API_BASE}/api/orders?table_number=${tableNumber}`),
        fetch(`${API_BASE}/api/clarifications?table_number=${tableNumber}`),
        fetch(`${API_BASE}/api/cart/${tableNumber}?client_session_id=${encodeURIComponent(clientSessionId)}`),
      ]);
      if (mRes.ok) setMenuData(await mRes.json());
      if (oRes.ok) setOrders(await oRes.json());
      if (cRes.ok) setClarifications(await cRes.json());
      if (cartRes.ok) {
        const cp = await cartRes.json();
        setOccupiedByOther(Boolean(cp.occupied_by_other));
        if (!cp.occupied_by_other && Array.isArray(cp.items)) {
          skipNextCartPersistRef.current = true;
          setCart(cp.items);
        }
      }
    } catch {}
  }, [tableNumber, clientSessionId]);

  const fetchBill = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/billing/${tableNumber}`);
      if (res.ok) setBillData(await res.json());
    } catch {}
  }, [tableNumber]);

  useEffect(() => {
    fetchTablesList();
  }, [fetchTablesList]);

  useEffect(() => {
    if (!tableSelected || tablePickerOpen) fetchTablesList();
  }, [tableSelected, tablePickerOpen, fetchTablesList]);

  useEffect(() => {
    if (!tableSelected) return;
    fetchMenuAndState();
    fetchBill();
  }, [tableSelected, fetchMenuAndState, fetchBill]);

  useEffect(() => {
    if (tableSelected && activeNav === 'bill') fetchBill();
  }, [tableSelected, activeNav, fetchBill]);

  const addItemToCart = useCallback(
    (dish, quantity = 1, customizations = [], special_instructions = '') => {
      if (occupiedByOther) {
        showToast(`Table ${tableNumber} is currently in another guest's unpaid session.`, 'warning');
        return;
      }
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
    [occupiedByOther, tableNumber, showToast]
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
        showToast(`Order sent to kitchen!`, 'success');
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
    sessionId: clientSessionId,
    onUiAction: handleVoiceUiAction,
  });

  const returnToLanding = useCallback(
    ({ settled = false } = {}) => {
      live.stop();
      stopScanner();
      skipNextCartPersistRef.current = true;
      setCart([]);
      setCartOpen(false);
      setRecommendationBox(null);
      setOccupiedByOther(false);
      setActiveNav('menu');
      rotateSessionId(tableNumber);
      setTableSelected(false);
      setSettledBanner(settled);
      fetchTablesList();
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    },
    [live, stopScanner, rotateSessionId, tableNumber, fetchTablesList]
  );

  useEffect(() => {
    const ws = new WebSocket(`${WS_URL}?role=customer&table=${tableNumber}`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'STOCK_UPDATED' || msg.type === 'MENU_UPDATED') {
          fetchMenuAndState();
        } else if (msg.type === 'ORDER_CREATED' || msg.type === 'ORDER_UPDATED' || msg.type === 'ORDER_STATUS_UPDATED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) {
            fetchMenuAndState();
            fetchBill();
            if (msg.type === 'ORDER_STATUS_UPDATED') {
              showToast(`Order ${msg.payload.status.toUpperCase()}!`, 'success');
            }
          }
        } else if (msg.type === 'CLARIFICATION_REQUESTED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) {
            fetchMenuAndState();
            setActiveNav('orders');
            showToast('Kitchen sent a question!', 'warning');
          }
        } else if (msg.type === 'PAYMENT_RECORDED' || msg.type === 'PAYMENT_CONFIRMED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) {
            fetchBill();
            fetchMenuAndState();
          }
        } else if (msg.type === 'BILL_SETTLED' || msg.type === 'TABLE_UPDATED') {
          if (Number(msg.payload?.table_number) === Number(tableNumber)) {
            if (msg.payload?.freed || msg.type === 'BILL_SETTLED') {
              returnToLanding({ settled: true });
              showToast(`Bill settled! Scan a QR code to start a new order.`, 'success');
            } else {
              fetchBill();
              fetchMenuAndState();
            }
          }
        }
      } catch {}
    };
    return () => ws.close();
  }, [tableNumber, fetchMenuAndState, fetchBill, showToast, returnToLanding]);

  const startScanner = useCallback(async () => {
    setScannerError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerError('Camera access is not supported in this browser. Use Select Table in the top corner.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      scanStreamRef.current = stream;
      setScannerOpen(true);
    } catch (err) {
      setScannerError(`Could not open camera (${err.message}). Check permissions or use Select Table in the corner.`);
    }
  }, []);

  useEffect(() => {
    if (!scannerOpen) return;
    const video = videoRef.current;
    const stream = scanStreamRef.current;
    if (!video || !stream) return;

    video.srcObject = stream;
    video.play().catch(() => {});

    let active = true;
    const detector = typeof window !== 'undefined' && 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;

    const tick = async () => {
      if (!active) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        try {
          let decoded = '';
          if (detector) {
            const codes = await detector.detect(video);
            if (codes.length > 0) decoded = codes[0].rawValue || '';
          }
          if (!decoded && canvasRef.current) {
            const canvas = canvasRef.current;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const qr = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
            if (qr?.data) decoded = qr.data;
          }
          if (decoded) {
            const tbl = extractTableFromQr(decoded);
            if (tbl) {
              active = false;
              showToast(`Scanned Table ${tbl}!`, 'success');
              enterTable(tbl);
              return;
            }
          }
        } catch {}
      }
      if (active) scanRafRef.current = requestAnimationFrame(tick);
    };
    scanRafRef.current = requestAnimationFrame(tick);

    return () => {
      active = false;
      if (scanRafRef.current) cancelAnimationFrame(scanRafRef.current);
    };
  }, [scannerOpen, enterTable, showToast]);

  useEffect(() => () => stopScanner(), [stopScanner]);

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
    if (skipNextCartPersistRef.current) {
      skipNextCartPersistRef.current = false;
      return;
    }
    fetch(`${API_BASE}/api/cart/${tableNumber}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_session_id: clientSessionId, items: cart }),
    }).catch(() => {});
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
        body: JSON.stringify({
          table_number: tableNumber,
          client_session_id: clientSessionId,
          customer_lang: lang,
          items: itemsToSubmit,
        }),
      });
      const data = await res.json();
      if (res.status === 409) {
        if (data.code === 'TABLE_OCCUPIED_BY_OTHER' || data.code === 'ACTIVE_ORDER_EXISTS') {
          skipNextCartPersistRef.current = true;
          setCart([]);
          setCartOpen(false);
          setOccupiedByOther(true);
          await Promise.all([fetchMenuAndState(), fetchBill()]);
          showToast(data.error, 'warning');
          return;
        }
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
      skipNextCartPersistRef.current = true;
      setCart([]);
      setCartOpen(false);
      setShortageAlert(null);
      setActiveNav('orders');
      await Promise.all([fetchMenuAndState(), fetchBill()]);
      showToast(data.merged ? 'Added to your ongoing order!' : 'Order sent to kitchen!', 'success');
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

  const verifyPhonePeTxn = useCallback(
    async (txnId) => {
      if (!txnId) return;
      setVerifyingPhonePe(true);
      try {
        const res = await fetch(`${API_BASE}/api/billing/${tableNumber}/phonepe/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ merchant_order_id: txnId }),
        });
        const data = await res.json();
        if (data.paid && data.table_freed) {
          setPhonepeTxn('');
          returnToLanding({ settled: true });
          showToast('PhonePe payment verified! Table is now free.', 'success');
        } else if (data.paid) {
          setPhonepeTxn('');
          await Promise.all([fetchBill(), fetchMenuAndState()]);
          showToast('PhonePe partial payment confirmed!', 'success');
        } else if (data.state === 'FAILED') {
          setPhonepeTxn('');
          try {
            window.history.replaceState({}, '', `?table=${tableNumber}`);
          } catch {}
          showToast('PhonePe payment failed or was cancelled.', 'error');
        } else {
          showToast(`PhonePe status: ${data.state || 'PENDING'}. Tap Check Status after completing.`, 'warning');
        }
      } catch (err) {
        showToast(err.message || 'Could not verify PhonePe payment', 'error');
      } finally {
        setVerifyingPhonePe(false);
      }
    },
    [tableNumber, returnToLanding, fetchBill, fetchMenuAndState, showToast]
  );

  useEffect(() => {
    if (!phonepeTxn || !tableSelected) return;
    setActiveNav('bill');
    verifyPhonePeTxn(phonepeTxn);
  }, [phonepeTxn, tableSelected, verifyPhonePeTxn]);

  const completePhonePeSandbox = async (txnId) => {
    if (!txnId) return;
    setVerifyingPhonePe(true);
    try {
      const res = await fetch(`${API_BASE}/api/billing/${tableNumber}/phonepe/sandbox-complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchant_order_id: txnId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Sandbox payment failed');
      setPhonepeSession(null);
      setPhonepeTxn('');
      if (data.table_freed) {
        returnToLanding({ settled: true });
        showToast('PhonePe Sandbox payment successful! Table is now free.', 'success');
      } else {
        await Promise.all([fetchBill(), fetchMenuAndState()]);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setVerifyingPhonePe(false);
    }
  };

  const submitPayment = async (chosenMethod) => {
    const amountToPay = Number(billData?.balance_due || 0);
    if (!amountToPay || amountToPay <= 0) return;

    if (chosenMethod === 'phonepe') {
      const res = await fetch(`${API_BASE}/api/billing/${tableNumber}/phonepe/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amountToPay,
          split_mode: 'full',
          payer_label: `Table ${tableNumber} Guest`,
          return_url: window.location.origin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not start PhonePe payment', 'error');
        return;
      }
      if (!data.sandbox_mode && data.redirect_url) {
        window.location.href = data.redirect_url;
        return;
      }
      setPhonepeSession(data);
      return;
    }

    const res = await fetch(`${API_BASE}/api/billing/${tableNumber}/pay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: amountToPay,
        method: 'counter',
        split_mode: 'full',
        payer_label: `Table ${tableNumber} Guest`,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      if (data.table_freed) {
        returnToLanding({ settled: true });
        showToast(`Payment successful! Scan a table QR to start a new order.`, 'success');
      } else if (data.pending_owner_approval) {
        await Promise.all([fetchBill(), fetchMenuAndState()]);
        showToast('Pay-at-counter request sent to Owner for confirmation.', 'warning');
      } else {
        await Promise.all([fetchBill(), fetchMenuAndState()]);
        showToast(`Paid ₹${amountToPay.toFixed(2)}!`, 'success');
      }
    } else {
      showToast(data.error || 'Payment failed', 'error');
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

  const isVoiceActive = live.status === 'listening' || live.status === 'speaking' || live.status === 'connecting';

  const tablePickerSheet = tablePickerOpen && (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center">
      <div className="bg-white w-full max-w-md rounded-t-3xl p-4 space-y-3 max-h-[80vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-[#1B2420]">Select Table</h3>
          <button onClick={() => setTablePickerOpen(false)} className="p-1 rounded-full hover:bg-[#EEF1EE]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (manualTableInput) enterTable(manualTableInput);
          }}
          className="flex gap-2"
        >
          <input
            type="number"
            min={1}
            value={manualTableInput}
            onChange={(e) => setManualTableInput(e.target.value)}
            placeholder="Enter table number (e.g. 4)"
            className="flex-1 px-3 py-2 border border-[#C3CBC5] rounded-xl text-xs"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#7A1E48] text-white text-xs font-bold">
            Open
          </button>
        </form>

        <div className="grid grid-cols-2 gap-2">
          {(availableTables.length > 0
            ? availableTables
            : [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ table_number: n, name: `Table ${n}`, capacity: 4, status: 'available' }))
          ).map((t) => {
            const busy = t.status !== 'available';
            return (
              <button
                key={t.table_number}
                onClick={() => enterTable(t.table_number)}
                className="p-3 rounded-2xl border border-[#DDE2DE] bg-[#F7F8F6] hover:border-[#7A1E48] text-left space-y-1 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm text-[#1B2420]">Table {t.table_number}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase ${
                      busy ? 'bg-[#FCEFC9] text-[#B87D0C]' : 'bg-[#DDEEE4] text-[#245540]'
                    }`}
                  >
                    {busy ? 'Occupied' : 'Free'}
                  </span>
                </div>
                <p className="text-[10px] text-[#4A5650]">{t.name} • {t.capacity} Seats</p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (!tableSelected) {
    return (
      <div className="min-h-screen bg-[#DDE2DE] flex justify-center">
        <div className="w-full max-w-md min-h-screen bg-[#F7F8F6] text-[#1B2420] shadow-2xl relative flex flex-col">
          {toast && (
            <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[90%] max-w-[380px] bg-[#1B2420] text-white px-4 py-2.5 rounded-full shadow-xl flex items-center gap-2 text-xs font-medium">
              <CheckCircle2 className="w-4 h-4 text-[#E3A01B] shrink-0" />
              <span>{toast.msg}</span>
            </div>
          )}

          {/* Landing Top Bar with Manual Table Selector in Corner */}
          <header className="px-4 py-3 flex items-center justify-between border-b border-[#DDE2DE] bg-white/90 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-[#7A1E48] text-[#E3A01B] flex items-center justify-center font-display text-lg font-bold shadow-sm shrink-0">
                R
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-base font-bold text-[#1B2420] truncate leading-tight">
                  {menuData.restaurant?.name || 'Rasa & Spice'}
                </h1>
                <p className="text-[10px] font-semibold text-[#7A1E48] uppercase tracking-wider">Voice-First Dining</p>
              </div>
            </div>

            <button
              onClick={() => setTablePickerOpen(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border border-[#C3CBC5] hover:border-[#7A1E48] text-xs font-bold text-[#1B2420] shadow-xs shrink-0"
            >
              <QrCode className="w-3.5 h-3.5 text-[#7A1E48]" />
              <span>Select Table</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#4A5650]" />
            </button>
          </header>

          {/* Phone-First Landing Body */}
          <main className="flex-1 px-5 py-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              {settledBanner && (
                <div className="bg-[#DDEEE4] border border-[#2F6B4F]/30 rounded-2xl p-3.5 flex items-center gap-2.5 text-[#245540] text-xs font-bold">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Bill paid! Thank you for dining. Scan a QR code to start a new order.</span>
                </div>
              )}

              <div className="space-y-1.5 text-center pt-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FBEFF4] text-[#7A1E48] text-[10px] font-extrabold uppercase tracking-wider">
                  <Sparkles className="w-3 h-3" /> No App • Just Speak
                </span>
                <h2 className="font-display text-2xl font-extrabold text-[#1B2420] leading-tight">
                  Scan the Table QR
                </h2>
                <p className="text-xs text-[#4A5650] max-w-xs mx-auto">
                  Open your camera to scan your table’s QR code and talk to Rasa in Marathi, Hindi or English.
                </p>
              </div>

              {/* Camera Scanner Card */}
              <div className="bg-white rounded-3xl border border-[#DDE2DE] p-4 shadow-sm space-y-4">
                {scannerOpen ? (
                  <div className="space-y-3">
                    <div className="relative rounded-2xl overflow-hidden bg-[#1B2420] aspect-square">
                      <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
                      <canvas ref={canvasRef} className="hidden" />
                      <div className="pointer-events-none absolute inset-8 border-2 border-[#E3A01B] rounded-2xl shadow-[0_0_0_9999px_rgba(27,36,32,0.38)]" />
                      <span className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-[#1B2420]/80 text-white px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap">
                        Point camera at table QR code
                      </span>
                    </div>
                    <button
                      onClick={stopScanner}
                      className="w-full py-2.5 rounded-full bg-[#EEF1EE] text-[#1B2420] text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <X className="w-4 h-4" /> Close Camera
                    </button>
                  </div>
                ) : (
                  <div className="py-5 flex flex-col items-center text-center space-y-4">
                    <div className="relative w-32 h-32 rounded-3xl bg-[#F7F8F6] border-2 border-dashed border-[#C3CBC5] flex items-center justify-center">
                      <QrCode className="w-16 h-16 text-[#7A1E48]" strokeWidth={1.6} />
                      <span className="w-4 h-4 rounded-full bg-[#E3A01B] border-2 border-white absolute -top-1.5 -right-1.5" />
                    </div>
                    <button
                      onClick={startScanner}
                      className="w-full py-3.5 rounded-full bg-[#7A1E48] hover:bg-[#5E1638] text-white font-bold text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      Scan QR with Camera
                    </button>
                  </div>
                )}

                {scannerError && (
                  <div className="bg-[#F8DEDA] border border-[#C2372B]/30 text-[#9E2A20] rounded-xl px-3 py-2 text-[11px] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{scannerError}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="text-center pb-2 space-y-1">
              <p className="text-[11px] text-[#7D8A82]">Can’t scan right now?</p>
              <button
                onClick={() => setTablePickerOpen(true)}
                className="text-xs font-bold text-[#7A1E48] underline underline-offset-4"
              >
                Choose your table manually
              </button>
            </div>
          </main>

          {tablePickerSheet}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#DDE2DE] flex justify-center">
      <div className="w-full max-w-md min-h-screen bg-[#F7F8F6] shadow-2xl relative flex flex-col pb-24">
        {toast && (
          <div
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full shadow-lg text-xs font-bold flex items-center gap-1.5 ${
              toast.tone === 'error'
                ? 'bg-[#C2372B] text-white'
                : toast.tone === 'warning'
                ? 'bg-[#E3A01B] text-[#1B2420]'
                : 'bg-[#1B2420] text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#E3A01B]" />
            <span>{toast.msg}</span>
          </div>
        )}

        {/* Kokum & Linen Top Mobile Bar */}
        <header className="sticky top-0 z-30 bg-[#F7F8F6]/95 backdrop-blur-md border-b border-[#DDE2DE] px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#7A1E48] text-white flex items-center justify-center font-display text-lg font-bold shadow-sm shrink-0">
              R
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-base font-bold text-[#1B2420] truncate leading-tight">
                {menuData.restaurant?.name || 'Rasa & Spice'}
              </h1>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setTablePickerOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#7A1E48]"
                  title="Switch table or scan QR"
                >
                  <QrCode className="w-3 h-3" /> Table {tableNumber} <ChevronDown className="w-3 h-3" />
                </button>
                <button
                  onClick={() => returnToLanding({ settled: false })}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-[#DDE2DE] text-[#4A5650] inline-flex items-center gap-0.5"
                  title="Scan QR"
                >
                  <Camera className="w-2.5 h-2.5" /> Scan
                </button>
              </div>
            </div>
          </div>

          <select
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Voice assistant language"
            className="bg-white border border-[#C3CBC5] rounded-full px-2.5 py-1.5 text-[11px] font-bold text-[#1B2420] shrink-0 max-w-[140px]"
          >
            {VOICE_LANG_OPTIONS.map((l) => (
              <option key={l.code} value={l.code}>
                🎙 {l.label}
              </option>
            ))}
          </select>
        </header>

        {/* Haldi Concentric Voice Mic Hero (Pure Voice, Zero Chat Transcript) */}
        <section className="px-4 pt-4 pb-2 flex flex-col items-center text-center">
          <div className="relative grid place-items-center h-28 w-28">
            <div
              className="mic-rings pointer-events-none absolute inset-0"
              data-active={isVoiceActive}
              style={{ '--lvl': live.status === 'speaking' ? 0.65 : live.micLevel }}
            />
            <button
              onClick={() => {
                if (!voiceKeySet) {
                  showToast('GEMINI_API_KEY key not set — tap menu below to browse & order.', 'warning');
                  return;
                }
                isVoiceActive ? live.stop() : live.start({ withMic: true });
              }}
              aria-label={isVoiceActive ? 'Stop voice waiter' : 'Start Order'}
              className={`relative z-10 grid place-items-center h-20 w-20 rounded-full text-[#3A0C22] shadow-[0_10px_28px_-8px_rgba(122,30,72,0.55)] transition-transform active:scale-95 cursor-pointer ${
                isVoiceActive ? 'bg-[#EBB232] scale-105' : 'bg-[#E3A01B] hover:bg-[#EBB232]'
              }`}
            >
              {isVoiceActive ? <Square className="w-7 h-7" fill="currentColor" /> : <Mic className="w-8 h-8" strokeWidth={2.2} />}
            </button>
          </div>
              <p className="font-display text-sm font-bold text-[#1B2420] mt-1">
            {live.status === 'connecting'
              ? 'Connecting Rasa…'
              : live.status === 'speaking'
              ? 'Rasa is speaking…'
              : live.status === 'listening'
              ? `Listening (${VOICE_LANG_OPTIONS.find((l) => l.code === lang)?.label || 'English'})`
              : 'Tap Mic to Start Order'}
          </p>
          {!voiceKeySet && (
            <p className="mt-1 text-[11px] font-semibold text-[#B87D0C]">
              Voice key not set (tap menu & bill controls work offline)
            </p>
          )}
          {live.errorMsg && (
            <div className="mt-2 w-full text-[11px] bg-[#F8DEDA] border border-[#C2372B]/30 text-[#9E2A20] rounded-xl px-3 py-2 flex items-center gap-2 text-left">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{live.errorMsg}</span>
            </div>
          )}
        </section>

        {/* Kitchen Clarification Banner */}
        {openClarifications.length > 0 && (
          <div className="mx-4 mt-2 bg-[#FCEFC9] border border-[#E3A01B] rounded-2xl p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#3A0C22]">
              <MessageSquareWarning className="w-4 h-4 text-[#7A1E48]" />
              <span>Kitchen Question</span>
            </div>
            {openClarifications.map((c) => (
              <div key={c.id} className="space-y-2">
                <p className="text-xs font-semibold text-[#1B2420]">
                  {lang === 'mr' ? c.question_mr : lang === 'hi' ? c.question_hi : c.question_en}
                </p>
                <div className="flex gap-2">
                  <input
                    value={clarifyReply[c.id] || ''}
                    onChange={(e) => setClarifyReply((p) => ({ ...p, [c.id]: e.target.value }))}
                    placeholder="Reply..."
                    className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E3A01B] rounded-xl"
                  />
                  <button
                    onClick={() => sendClarificationReply(c.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#7A1E48] text-white text-xs font-bold"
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
          <main className="px-4 pt-2 space-y-3">
            {/* Inline Live Editable Cart directly on Home Screen */}
            {cart.length > 0 && (
              <section className="bg-white border-2 border-[#7A1E48] rounded-2xl p-3 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#7A1E48] text-white flex items-center justify-center">
                      <ShoppingBag className="w-3.5 h-3.5" />
                    </span>
                    <span className="font-display text-sm font-bold text-[#1B2420]">
                      Your Table Cart ({cartCount})
                    </span>
                  </div>
                  <span className="text-sm font-extrabold text-[#7A1E48]">₹{cartTotal.toFixed(0)}</span>
                </div>

                {shortageAlert && (
                  <div className="bg-[#F8DEDA] border border-[#C2372B] rounded-xl p-2.5 space-y-1.5 text-[11px]">
                    {shortageAlert.shortages?.map((s) => (
                      <p key={s.dish_id} className="text-[#9E2A20] font-semibold">
                        Only <strong>{s.available_qty}</strong> of {s.dish_name} left (requested {s.requested_qty}).
                      </p>
                    ))}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        onClick={acceptShortageAvailableQty}
                        className="px-2.5 py-1 rounded-lg bg-[#C2372B] text-white font-bold text-[10px]"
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
                          className="px-2 py-1 rounded-lg bg-white border border-[#C2372B]/30 text-[10px] font-semibold"
                        >
                          + {alt.name} (₹{alt.price})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {cart.map((line) => (
                    <div key={line.line_id} className="flex items-center justify-between gap-2 bg-[#F7F8F6] rounded-xl px-2.5 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#1B2420] truncate">{dishDisplayName(line)}</p>
                        {line.customizations?.length > 0 && (
                          <p className="text-[10px] text-[#7A1E48] truncate">
                            {line.customizations.map((c) => c.label).join(' • ')}
                          </p>
                        )}
                        {line.special_instructions && (
                          <p className="text-[10px] text-[#4A5650] italic truncate">“{line.special_instructions}”</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="inline-flex items-center gap-1.5 bg-white border border-[#C3CBC5] rounded-full px-1.5 py-0.5">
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
                          className="text-[#7D8A82] hover:text-[#C2372B]"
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
                  className="w-full py-2.5 rounded-full bg-[#7A1E48] hover:bg-[#5E1638] text-white font-bold text-xs shadow-sm disabled:opacity-50"
                >
                  {placingOrder ? 'Sending to Kitchen…' : `Confirm Order • ₹${cartTotal.toFixed(0)} (incl. GST)`}
                </button>
              </section>
            )}

            {occupiedByOther && (
              <div className="bg-[#FCEFC9] border border-[#E3A01B] rounded-2xl p-3 space-y-2">
                <p className="text-xs font-bold text-[#1B2420]">
                  Table {tableNumber} is currently occupied by an active unpaid session. Wait until their bill is settled before starting a new order.
                </p>
              </div>
            )}

            {/* Quick Table Assistance Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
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
                    className="shrink-0 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-white border border-[#C3CBC5] text-[11px] font-semibold text-[#33403A]"
                  >
                    <Icon className="w-3 h-3 text-[#7A1E48]" />
                    {svc.label}
                  </button>
                );
              })}
            </div>

            {/* Recommendation Spotlight (Plain Background) */}
            {recommendationBox && (
              <div className="space-y-2 py-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#3A0C22] flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-[#7A1E48]" /> Rasa Recommends
                  </span>
                  <button onClick={() => setRecommendationBox(null)}>
                    <X className="w-4 h-4 text-[#4A5650]" />
                  </button>
                </div>
                <p className="text-[11px] text-[#33403A]">{recommendationBox.reason}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {recommendationBox.dishes.map((d) => (
                    <div key={d.id} className="shrink-0 w-36 bg-white rounded-xl p-2 border border-[#DDE2DE] space-y-1">
                      <img src={`${API_BASE}${d.image_url}`} alt={d.name} className="w-full h-16 rounded-lg object-cover" />
                      <p className="text-[11px] font-bold truncate">{dishDisplayName(d)}</p>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-extrabold text-[#7A1E48]">₹{d.price}</span>
                        <button
                          disabled={!d.available || d.stock <= 0 || occupiedByOther}
                          onClick={() => addItemToCart(d, 1)}
                          className="px-2 py-0.5 rounded-full bg-[#7A1E48] text-white text-[10px] font-bold disabled:opacity-40"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Search + Veg */}
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#7D8A82] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Misal, Chai, Bhakri…"
                  className="w-full pl-9 pr-3 py-2 bg-white border border-[#C3CBC5] rounded-full text-xs"
                />
              </div>
              <button
                onClick={() => setVegOnly((v) => !v)}
                className={`px-3.5 py-2 rounded-full border text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 ${
                  vegOnly ? 'bg-[#2F6B4F] text-white border-[#2F6B4F]' : 'bg-white text-[#33403A] border-[#C3CBC5]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${vegOnly ? 'bg-white' : 'bg-[#2F6B4F]'}`} />
                Veg
              </button>
            </div>

            {/* Category Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                onClick={() => setSelectedCategory('all')}
                className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-bold ${
                  selectedCategory === 'all' ? 'bg-[#1B2420] text-white' : 'bg-white text-[#4A5650] border border-[#C3CBC5]'
                }`}
              >
                All
              </button>
              {menuData.categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`shrink-0 px-3 py-1 rounded-full text-[11px] font-bold ${
                    selectedCategory === cat.id ? 'bg-[#7A1E48] text-white' : 'bg-white text-[#4A5650] border border-[#C3CBC5]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Compact 2-Column Small Dish Tiles */}
            <div className="grid grid-cols-2 gap-2.5">
              {filteredItems.map((dish) => {
                const soldOut = !dish.available || dish.stock <= 0;
                const lowStock = !soldOut && dish.stock <= 5;
                const spice = SPICE_BADGE[dish.spice_level] || SPICE_BADGE.medium;

                return (
                  <article
                    key={dish.id}
                    className={`bg-white rounded-2xl border border-[#DDE2DE] overflow-hidden shadow-xs flex flex-col ${
                      soldOut ? 'opacity-65' : ''
                    }`}
                  >
                    <div
                      onClick={() => openDishModal(dish)}
                      className="relative h-24 overflow-hidden bg-[#EEF1EE] cursor-pointer"
                    >
                      <img src={`${API_BASE}${dish.image_url}`} alt={dish.name} className="w-full h-full object-cover" />
                      <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded bg-white/95 flex items-center justify-center shadow-xs">
                        <span className={`w-2 h-2 rounded-full ${dish.is_veg ? 'bg-[#2F6B4F]' : 'bg-[#C2372B]'}`} />
                      </span>
                      {soldOut ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-[#C2372B] text-white text-[9px] font-bold">
                          Out
                        </span>
                      ) : lowStock ? (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-[#E3A01B] text-[#1B2420] text-[9px] font-extrabold">
                          {dish.stock} left
                        </span>
                      ) : null}
                    </div>

                    <div className="p-2.5 flex-1 flex flex-col justify-between gap-2">
                      <div onClick={() => openDishModal(dish)} className="cursor-pointer space-y-1">
                        <h3 className="font-display text-xs font-bold text-[#1B2420] leading-tight line-clamp-2">
                          {dishDisplayName(dish)}
                        </h3>
                        <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold ${spice.color}`}>
                          <Flame className="w-2.5 h-2.5" /> {spice.label}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-[#EEF1EE]">
                        <span className="text-xs font-extrabold text-[#1B2420]">₹{dish.price}</span>
                        <button
                          disabled={soldOut || occupiedByOther}
                          onClick={() => addItemToCart(dish, 1)}
                          className="px-2.5 py-1 rounded-full bg-[#7A1E48] text-white text-[10px] font-bold disabled:opacity-40 inline-flex items-center gap-0.5"
                        >
                          <Plus className="w-3 h-3" /> {occupiedByOther ? 'Occupied' : 'Add'}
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
          <main className="px-4 pt-3 space-y-3">
            <h2 className="font-display text-lg font-bold">From the Kitchen</h2>
            {orders.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center text-xs text-[#7D8A82] border border-[#DDE2DE]">
                No orders yet. Tap the Haldi mic or add dishes from the menu.
              </div>
            ) : (
              orders.map((ord) => (
                <div key={ord.id} className="bg-white border border-[#DDE2DE] rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs">{ord.id}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        ord.status === 'ready'
                          ? 'bg-[#DDEEE4] text-[#245540]'
                          : ord.status === 'preparing'
                          ? 'bg-[#FCEFC9] text-[#B87D0C]'
                          : 'bg-[#FBEFF4] text-[#7A1E48]'
                      }`}
                    >
                      {ord.status}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs text-[#33403A]">
                    {ord.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between">
                        <span>{it.quantity} × {dishDisplayName(it)}</span>
                        <span className="font-semibold">₹{it.unit_price * it.quantity}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-2 border-t border-[#EEF1EE] flex justify-between text-xs font-extrabold">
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
          <main className="px-4 pt-3 space-y-4">
            <h2 className="font-display text-lg font-bold">Table {tableNumber} Bill</h2>
            {!billData ? (
              <div className="bg-white rounded-2xl p-6 text-center text-xs text-[#7D8A82]">Loading bill…</div>
            ) : (
              <>
                <div className="bg-white rounded-2xl p-4 border border-[#DDE2DE] space-y-2 text-xs">
                  <div className="flex justify-between text-[#4A5650]">
                    <span>Subtotal</span>
                    <span>₹{billData.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-[#4A5650]">
                    <span>GST (5%)</span>
                    <span>₹{billData.gst_amount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-[#1B2420]">
                    <span>Grand Total</span>
                    <span>₹{billData.grand_total.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-[#2F6B4F] font-semibold">
                    <span>Paid</span>
                    <span>- ₹{billData.paid_amount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#7A1E48] pt-2 border-t border-[#EEF1EE]">
                    <span>Balance Due</span>
                    <span>₹{billData.balance_due.toFixed(2)}</span>
                  </div>
                </div>

                {billData.balance_due > 0 ? (
                  <div className="bg-white rounded-2xl p-4 border border-[#DDE2DE] space-y-3">
                    {phonepeSession && (
                      <div className="bg-[#F6F0FA] border border-[#5F259F]/40 rounded-xl p-3.5 text-xs space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#5F259F]">PhonePe Sandbox Checkout</span>
                          <button onClick={() => setPhonepeSession(null)} className="text-[#4A5650]">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <p className="text-[11px] text-[#33403A]">
                          Amount: <strong>₹{Number(phonepeSession.amount).toFixed(2)}</strong> • Order: {phonepeSession.merchant_order_id}
                        </p>
                        {phonepeSession.key_not_set ? (
                          <p className="text-[11px] font-semibold text-[#B87D0C] bg-[#FCEFC9]/80 px-2.5 py-1.5 rounded-lg">
                            PhonePe credentials not set — using Sandbox test mode.
                          </p>
                        ) : phonepeSession.gateway_unavailable ? (
                          <p className="text-[11px] text-[#9E2A20] bg-[#F8DEDA] px-2.5 py-1.5 rounded-lg">
                            PhonePe UAT unavailable right now. Use Test Complete below.
                          </p>
                        ) : null}
                        <div className="space-y-2">
                          {phonepeSession.redirect_url && (
                            <a
                              href={phonepeSession.redirect_url}
                              className="block w-full py-2.5 rounded-full bg-[#5F259F] text-white font-bold text-center text-xs"
                            >
                              Open PhonePe UAT Checkout →
                            </a>
                          )}
                          <button
                            onClick={() => completePhonePeSandbox(phonepeSession.merchant_order_id)}
                            disabled={verifyingPhonePe}
                            className="w-full py-2.5 rounded-full bg-[#2F6B4F] text-white font-bold text-xs disabled:opacity-40 cursor-pointer"
                          >
                            {verifyingPhonePe ? 'Completing…' : 'Complete Test Payment (Sandbox Fallback)'}
                          </button>
                        </div>
                      </div>
                    )}

                    {phonepeTxn && (
                      <div className="bg-[#EEF1EE] border border-[#7A1E48]/30 rounded-xl p-3 text-xs space-y-2">
                        <p className="font-bold text-[#7A1E48]">
                          {verifyingPhonePe ? 'Verifying PhonePe payment…' : `PhonePe Txn: ${phonepeTxn}`}
                        </p>
                        {!verifyingPhonePe && (
                          <div className="space-y-1.5">
                            <button
                              onClick={() => verifyPhonePeTxn(phonepeTxn)}
                              className="w-full py-2 rounded-full bg-[#7A1E48] text-white font-bold text-xs"
                            >
                              Check PhonePe Payment Status
                            </button>
                            <button
                              onClick={() => completePhonePeSandbox(phonepeTxn)}
                              className="w-full py-2 rounded-full bg-[#2F6B4F] text-white font-bold text-xs"
                            >
                              Complete Test Payment (Sandbox)
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {!billData.all_served && billData.orders?.length > 0 && (
                      <div className="bg-[#FCEFC9] border border-[#E3A01B] rounded-xl p-3 text-xs text-[#1B2420] space-y-1">
                        <p className="font-bold">🍳 Order still in kitchen ({(billData.order_statuses || []).join(', ')})</p>
                        <p className="text-[11px] text-[#4A5650]">
                          You can pay the bill as soon as your food is served.
                        </p>
                      </div>
                    )}

                    {billData.pending_owner_approval && (
                      <div className="bg-[#FCEFC9] border border-[#E3A01B] rounded-xl p-3 text-xs text-[#1B2420] space-y-1">
                        <p className="font-bold">⏳ Waiting for Owner Confirmation</p>
                        <p className="text-[11px] text-[#4A5650]">
                          Your pay-at-counter request has been sent to the owner. Once accepted, Table {tableNumber} will be freed automatically.
                        </p>
                      </div>
                    )}

                    <div className="space-y-2">
                      <button
                        onClick={() => submitPayment('phonepe')}
                        disabled={!billData.all_served || verifyingPhonePe}
                        className="w-full py-3 rounded-full bg-[#5F259F] text-white font-bold text-xs disabled:opacity-40 cursor-pointer"
                      >
                        {!billData.all_served
                          ? 'Pay via PhonePe (Waiting for order to be served)'
                          : `Pay via PhonePe ₹${billData.balance_due.toFixed(2)}`}
                      </button>

                      <button
                        onClick={() => submitPayment('counter')}
                        disabled={!billData.all_served || verifyingPhonePe || billData.pending_owner_approval}
                        className="w-full py-3 rounded-full bg-[#2F6B4F] text-white font-bold text-xs disabled:opacity-40 cursor-pointer"
                      >
                        {billData.pending_owner_approval
                          ? 'Awaiting Owner Confirmation at Counter…'
                          : !billData.all_served
                          ? 'Pay at Counter (Waiting for order to be served)'
                          : `Pay at Counter ₹${billData.balance_due.toFixed(2)}`}
                      </button>
                    </div>
                  </div>
                ) : billData.orders?.length > 0 ? (
                  <div className="bg-[#DDEEE4] border border-[#2F6B4F]/30 rounded-2xl p-4 flex items-center gap-2 text-[#245540] text-xs font-bold">
                    <CheckCircle2 className="w-5 h-5" />
                    Bill paid! Table {tableNumber} is now free.
                  </div>
                ) : (
                  <div className="bg-white border border-[#DDE2DE] rounded-2xl p-4 text-center text-xs text-[#4A5650]">
                    No active bill on Table {tableNumber}. You can place an order from the Menu.
                  </div>
                )}
              </>
            )}
          </main>
        )}

        {cartCount > 0 && activeNav !== 'menu' && (
          <div className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 w-[92%] max-w-[420px]">
            <button
              onClick={() => setCartOpen(true)}
              className="w-full bg-[#1B2420] text-white rounded-full px-4 py-3 shadow-2xl flex items-center justify-between"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-[#E3A01B] text-[#1B2420] flex items-center justify-center">
                  <ShoppingBag className="w-4 h-4" />
                </span>
                <span className="text-xs font-bold">{cartCount} Items • View Cart</span>
              </div>
              <span className="text-sm font-extrabold text-[#E3A01B]">₹{cartTotal}</span>
            </button>
          </div>
        )}

        {/* Mobile Bottom Navigation */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-md bg-white/95 backdrop-blur-md border-t border-[#DDE2DE] px-4 py-2 grid grid-cols-3 gap-2">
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
                    <p className="text-[11px] text-[#4A5650]">{detailDish.name_mr} • {detailDish.stock} left</p>
                  </div>
                  <span className="text-lg font-extrabold text-[#7A1E48]">₹{detailDish.price}</span>
                </div>
                <p className="text-xs text-[#33403A]">{detailDish.description}</p>

                {Object.keys(detailDish.attributes || {}).length > 0 && (
                  <div className="bg-[#F7F8F6] rounded-xl p-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
                    {Object.entries(detailDish.attributes).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-[#7D8A82] block">{k}</span>
                        <span className="font-semibold text-[#1B2420]">{String(v)}</span>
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
                      <h4 className="text-xs font-bold text-[#1B2420]">{grp.name}</h4>
                      <div className="grid grid-cols-2 gap-1.5">
                        {grp.options.map((opt) => {
                          const active = chosen.some((o) => o.id === opt.id);
                          return (
                            <button
                              key={opt.id}
                              onClick={() => toggleCustomOption(grp, opt)}
                              className={`px-2.5 py-2 rounded-xl border text-left text-[11px] font-semibold flex justify-between ${
                                active ? 'border-[#7A1E48] bg-[#FBEFF4] text-[#7A1E48]' : 'border-[#C3CBC5] text-[#33403A]'
                              }`}
                            >
                              <span>{opt.label}</span>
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
                  className="w-full px-3 py-2 rounded-xl border border-[#C3CBC5] text-xs"
                />

                <div className="flex items-center gap-2 pt-1">
                  <div className="flex items-center gap-1 bg-[#EEF1EE] rounded-full p-1">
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
                    className="flex-1 py-2.5 rounded-full bg-[#7A1E48] text-white font-bold text-xs disabled:opacity-40"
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

        {/* Comparison Bottom Sheet */}
        {compareDishes && (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl p-4 max-h-[85vh] overflow-y-auto space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-base flex items-center gap-1.5">
                  <Scale className="w-4 h-4 text-[#7A1E48]" /> Compare Dishes
                </span>
                <button onClick={() => setCompareDishes(null)}><X className="w-4 h-4" /></button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {compareDishes.map((d) => (
                  <div key={d.id} className="border border-[#DDE2DE] rounded-2xl p-2.5 space-y-2 text-xs">
                    <img src={`${API_BASE}${d.image_url}`} alt={d.name} className="w-full h-24 object-cover rounded-xl" />
                    <p className="font-bold">{dishDisplayName(d)}</p>
                    <p className="font-extrabold text-[#7A1E48]">₹{d.price}</p>
                    <p className="text-[10px] text-[#4A5650]">Spice: {d.spice_level} • {d.stock} left</p>
                    <button
                      onClick={() => {
                        addItemToCart(d, 1);
                        setCompareDishes(null);
                      }}
                      className="w-full py-1.5 rounded-full bg-[#7A1E48] text-white text-[11px] font-bold"
                    >
                      + Add
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Cart Drawer */}
        {cartOpen && (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-end justify-center">
            <div className="bg-white w-full max-w-md rounded-t-3xl max-h-[88vh] flex flex-col shadow-2xl">
              <div className="p-4 border-b border-[#DDE2DE] flex items-center justify-between">
                <h3 className="font-display text-lg font-bold">Table {tableNumber} Cart</h3>
                <button onClick={() => setCartOpen(false)}><X className="w-5 h-5" /></button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {cart.map((line) => (
                  <div key={line.line_id} className="bg-[#F7F8F6] rounded-2xl p-2.5 border border-[#DDE2DE] flex gap-2.5">
                    <img src={`${API_BASE}${line.image_url}`} alt={line.name} className="w-14 h-14 rounded-xl object-cover shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <h4 className="font-bold text-xs">{dishDisplayName(line)}</h4>
                        <button onClick={() => setCart((p) => p.filter((c) => c.line_id !== line.line_id))}>
                          <Trash2 className="w-3.5 h-3.5 text-[#7D8A82]" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <div className="inline-flex items-center gap-2 bg-white border rounded-full px-2 py-0.5">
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
                <div className="p-4 border-t border-[#DDE2DE] bg-[#F7F8F6] space-y-2.5">
                  <div className="flex justify-between text-sm font-extrabold">
                    <span>Total (incl. 5% GST)</span>
                    <span>₹{cartTotal.toFixed(2)}</span>
                  </div>
                  <button
                    disabled={placingOrder}
                    onClick={() => placeCartOrder()}
                    className="w-full py-3 rounded-full bg-[#7A1E48] text-white font-bold text-xs disabled:opacity-50"
                  >
                    {placingOrder ? 'Sending…' : 'Confirm & Send to Kitchen'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        {tablePickerSheet}
      </div>
    </div>
  );
}
