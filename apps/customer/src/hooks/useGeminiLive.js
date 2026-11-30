import { useCallback, useEffect, useRef, useState } from 'react';

const WS_BASE = import.meta.env.VITE_WS_URL || 'ws://localhost:4000/ws';

function floatTo16BitPCM(float32Array) {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32Array.length; i++) {
    const s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

function downsampleBuffer(buffer, inputRate, outputRate = 16000) {
  if (inputRate === outputRate) return buffer;
  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

export function useGeminiLive({ role, tableNumber = 4, lang = 'en', onUiAction }) {
  const [status, setStatus] = useState('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [micLevel, setMicLevel] = useState(0);

  const wsRef = useRef(null);
  const readyRef = useRef(false);
  const micCtxRef = useRef(null);
  const playCtxRef = useRef(null);
  const streamRef = useRef(null);
  const procRef = useRef(null);
  const nextPlayTimeRef = useRef(0);
  const activeSourcesRef = useRef([]);
  const aiSpeakingUntilRef = useRef(0);
  const onUiActionRef = useRef(onUiAction);
  onUiActionRef.current = onUiAction;

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try { src.stop(); } catch {}
    }
    activeSourcesRef.current = [];
    aiSpeakingUntilRef.current = 0;
    if (playCtxRef.current) nextPlayTimeRef.current = playCtxRef.current.currentTime;
  }, []);

  const playPcm24k = useCallback((base64Data) => {
    if (!playCtxRef.current) {
      playCtxRef.current = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
      nextPlayTimeRef.current = playCtxRef.current.currentTime;
    }
    const ctx = playCtxRef.current;
    if (ctx.state === 'suspended') ctx.resume();

    const int16 = base64ToInt16(base64Data);
    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.015, nextPlayTimeRef.current);
    src.start(startAt);
    nextPlayTimeRef.current = startAt + audioBuffer.duration;
    aiSpeakingUntilRef.current = Date.now() + Math.ceil((nextPlayTimeRef.current - ctx.currentTime) * 1000) + 160;
    activeSourcesRef.current.push(src);

    setStatus('speaking');
    src.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
      if (activeSourcesRef.current.length === 0) {
        setStatus((prev) => (prev === 'speaking' ? 'listening' : prev));
      }
    };
  }, []);

  const stop = useCallback(() => {
    readyRef.current = false;
    stopPlayback();
    if (procRef.current) { try { procRef.current.disconnect(); } catch {} procRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    if (micCtxRef.current) { try { micCtxRef.current.close(); } catch {} micCtxRef.current = null; }
    if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
    setMicLevel(0);
    setStatus('idle');
  }, [stopPlayback]);

  const start = useCallback(async ({ withMic = true } = {}) => {
    stop();
    setErrorMsg('');
    setStatus('connecting');

    if (!playCtxRef.current) {
      playCtxRef.current = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    }
    if (playCtxRef.current.state === 'suspended') playCtxRef.current.resume();

    // Open WebSocket AND request microphone simultaneously to minimize startup time
    const liveUrl = WS_BASE.replace(/\/ws$/, '/ws/live');
    const ws = new WebSocket(`${liveUrl}?role=${role}&table=${tableNumber}&lang=${lang}`);
    wsRef.current = ws;

    if (withMic) {
      navigator.mediaDevices
        .getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        })
        .then((stream) => {
          if (wsRef.current !== ws) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          const micCtx = new (window.AudioContext || window.webkitAudioContext)();
          micCtxRef.current = micCtx;
          const source = micCtx.createMediaStreamSource(stream);
          const proc = micCtx.createScriptProcessor(2048, 1, 1);
          const silentGain = micCtx.createGain();
          silentGain.gain.value = 0;
          procRef.current = proc;

          proc.onaudioprocess = (e) => {
            if (!readyRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
            if (Date.now() < aiSpeakingUntilRef.current) {
              setMicLevel(0);
              return;
            }
            const input = e.inputBuffer.getChannelData(0);
            let sum = 0;
            for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
            setMicLevel(Math.min(1, Math.sqrt(sum / input.length) * 6));

            const downsampled = downsampleBuffer(input, micCtx.sampleRate, 16000);
            wsRef.current.send(JSON.stringify({ type: 'audio', data: uint8ToBase64(floatTo16BitPCM(downsampled)) }));
          };

          source.connect(proc);
          proc.connect(silentGain);
          silentGain.connect(micCtx.destination);
        })
        .catch((micErr) => setErrorMsg(`Mic unavailable (${micErr.message}).`));
    }

    ws.onmessage = async (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'LIVE_READY') {
          readyRef.current = true;
          setStatus('listening');
        } else if (msg.type === 'AUDIO_OUT') {
          playPcm24k(msg.data);
        } else if (msg.type === 'INTERRUPTED') {
          stopPlayback();
          setStatus('listening');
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
  }, [lang, playPcm24k, role, stop, stopPlayback, tableNumber]);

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
