import { useCallback, useEffect, useRef, useState } from 'react';

const WS_BASE = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

const WORKLET_CODE = `
class RasaCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.buf = new Int16Array(640); // 40 ms @ 16kHz
    this.n = 0;
    this.pos = 0;
    this.level = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let sum = 0;
    for (let i = 0; i < ch.length; i++) sum += ch[i] * ch[i];
    this.level = Math.max(Math.sqrt(sum / ch.length), this.level * 0.85);
    while (this.pos < ch.length) {
      const i = Math.floor(this.pos);
      const f = this.pos - i;
      const a = ch[i];
      const b = i + 1 < ch.length ? ch[i + 1] : a;
      let s = a + (b - a) * f;
      s = Math.max(-1, Math.min(1, s));
      this.buf[this.n++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.n === this.buf.length) {
        this.port.postMessage({ pcm: this.buf.buffer.slice(0), level: this.level });
        this.n = 0;
      }
      this.pos += this.ratio;
    }
    this.pos -= ch.length;
    return true;
  }
}
registerProcessor('rasa-capture', RasaCapture);
`;

export function useGeminiLive({ role, tableNumber = 4, lang = 'en', sessionId = '', onUiAction }) {
  const [status, setStatus] = useState('idle'); // idle | connecting | listening | speaking | error
  const [errorMsg, setErrorMsg] = useState('');
  const [micLevel, setMicLevel] = useState(0);

  const wsRef = useRef(null);
  const readyRef = useRef(false);
  const inCtxRef = useRef(null);
  const outCtxRef = useRef(null);
  const outGainRef = useRef(null);
  const analyserRef = useRef(null);
  const nodeRef = useRef(null);
  const streamRef = useRef(null);
  const sourcesRef = useRef(new Set());
  const nextTimeRef = useRef(0);
  const onUiActionRef = useRef(onUiAction);
  onUiActionRef.current = onUiAction;

  const flushPlayback = useCallback(() => {
    for (const s of sourcesRef.current) {
      try { s.stop(); } catch {}
    }
    sourcesRef.current.clear();
    nextTimeRef.current = 0;
  }, []);

  const playBinaryPcm24k = useCallback((buf) => {
    const ctx = outCtxRef.current;
    const outGain = outGainRef.current;
    if (!ctx || !outGain) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const pcm = new Int16Array(buf);
    if (!pcm.length) return;
    const audio = ctx.createBuffer(1, pcm.length, 24000);
    const ch = audio.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;

    const src = ctx.createBufferSource();
    src.buffer = audio;
    src.connect(outGain);
    const now = ctx.currentTime;
    if (nextTimeRef.current < now + 0.025) nextTimeRef.current = now + 0.025;
    src.start(nextTimeRef.current);
    nextTimeRef.current += audio.duration;
    sourcesRef.current.add(src);

    setStatus('speaking');
    src.onended = () => {
      sourcesRef.current.delete(src);
      if (sourcesRef.current.size === 0) {
        setStatus((prev) => (prev === 'speaking' ? 'listening' : prev));
      }
    };
  }, []);

  const stop = useCallback(() => {
    readyRef.current = false;
    flushPlayback();
    try { nodeRef.current?.port.close(); } catch {}
    try { nodeRef.current?.disconnect(); } catch {}
    nodeRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    inCtxRef.current?.close().catch(() => {});
    inCtxRef.current = null;
    outCtxRef.current?.close().catch(() => {});
    outCtxRef.current = null;
    outGainRef.current = null;
    analyserRef.current = null;
    if (wsRef.current) {
      try { wsRef.current.close(); } catch {}
      wsRef.current = null;
    }
    setMicLevel(0);
    setStatus('idle');
  }, [flushPlayback]);

  const start = useCallback(async ({ withMic = true } = {}) => {
    stop();
    setErrorMsg('');
    setStatus('connecting');

    const liveUrl = WS_BASE.replace(/\/ws$/, '/ws/live');
    const ws = new WebSocket(
      `${liveUrl}?role=${role}&table=${tableNumber}&lang=${lang}${sessionId ? `&session_id=${encodeURIComponent(sessionId)}` : ''}`
    );
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    const outCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    outCtxRef.current = outCtx;
    const outGain = outCtx.createGain();
    const analyser = outCtx.createAnalyser();
    analyser.fftSize = 256;
    outGain.connect(analyser).connect(outCtx.destination);
    outGainRef.current = outGain;
    analyserRef.current = analyser;
    outCtx.resume().catch(() => {});

    if (withMic) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (wsRef.current !== ws) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const inCtx = new (window.AudioContext || window.webkitAudioContext)();
        inCtxRef.current = inCtx;
        await inCtx.resume().catch(() => {});

        const blobUrl = URL.createObjectURL(new Blob([WORKLET_CODE], { type: 'application/javascript' }));
        await inCtx.audioWorklet.addModule(blobUrl);
        URL.revokeObjectURL(blobUrl);

        if (wsRef.current !== ws) return;
        const src = inCtx.createMediaStreamSource(stream);
        const node = new AudioWorkletNode(inCtx, 'rasa-capture');
        nodeRef.current = node;
        src.connect(node);
        const sink = inCtx.createGain();
        sink.gain.value = 0;
        node.connect(sink).connect(inCtx.destination);

        node.port.onmessage = (ev) => {
          setMicLevel(Math.min(1, ev.data.level * 4));
          if (readyRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(ev.data.pcm);
          }
        };
      } catch (micErr) {
        setErrorMsg(`Mic unavailable (${micErr.message}).`);
      }
    }

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') {
        playBinaryPcm24k(event.data);
        return;
      }
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'LIVE_READY') {
          readyRef.current = true;
          setStatus('listening');
        } else if (msg.type === 'INTERRUPTED') {
          flushPlayback();
          setStatus('listening');
        } else if (msg.type === 'TURN_COMPLETE') {
          if (sourcesRef.current.size === 0) setStatus('listening');
        } else if (msg.type === 'UI_ACTION') {
          onUiActionRef.current?.(msg.action, msg.payload);
        } else if (msg.type === 'LIVE_ERROR') {
          setErrorMsg(msg.message);
          setStatus('error');
        } else if (msg.type === 'LIVE_CLOSED') {
          readyRef.current = false;
          setStatus((s) => (s === 'error' ? 'error' : 'idle'));
        }
      } catch {}
    };

    ws.onerror = () => {
      setErrorMsg('Could not connect to Gemini Live WebSocket.');
      setStatus('error');
    };
    ws.onclose = () => {
      readyRef.current = false;
      setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
    };
  }, [flushPlayback, lang, playBinaryPcm24k, role, sessionId, stop, tableNumber]);

  const sendText = useCallback((text) => {
    if (!text.trim()) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
    }
  }, []);

  const announce = useCallback((text) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'announce', text }));
      return true;
    }
    return false;
  }, []);

  const syncCart = useCallback((cart) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'cart_sync', cart }));
    }
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { status, errorMsg, micLevel, start, stop, sendText, announce, syncCart };
}
