# RasaVoice — Multilingual, Voice-First Restaurant Ecosystem

A unified, Dockerized restaurant platform powered by **Gemini Live Speech-to-Speech** (`gemini-2.5-flash-native-audio-preview`) and **PostgreSQL (Supabase)** across **3 completely independent frontend applications**:

## Standalone Starting Links

| Interface | Starting URL | Purpose |
|---|---|---|
| **Customer Digital Menu & AI Waiter** | `http://localhost:3001/?table=4` | QR table ordering, voice-controlled UI, editable cart, real-time stock, service requests, UPI/split billing |
| **Kitchen Voice Display (KDS)** | `http://localhost:3002` | Real-time incoming order TTS announcements (Marathi/Hindi/English), hands-free voice stock & order controls, bilingual customer clarifications |
| **Owner Voice-First ERP** | `http://localhost:3003` | Voice-first business Q&A, Lost-Demand Intelligence, customizable menu & paper menu digitizer, table & QR card generator |
| **Backend API & Live WS Proxy** | `http://localhost:4000` | Express REST API, PostgreSQL transactions, `/ws` real-time sync, `/ws/live` Gemini Live audio proxy |

## Setup `.env`

Add your `GEMINI_API_KEY` in `.env` (PostgreSQL credentials are already configured):

```env
GEMINI_API_KEY=your_gemini_api_key_here
```

## Run Everything with Docker

```bash
docker compose up --build
```

