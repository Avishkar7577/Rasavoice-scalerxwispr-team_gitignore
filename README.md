# RasaVoice — Multilingual, Voice-First Restaurant Ecosystem

A unified, Dockerized restaurant platform powered by **Gemini Live Speech-to-Speech** (`gemini-3.8-live` / `gemini-2.5-flash-native-audio-preview`), **PhonePe Standard Checkout v2**, and **PostgreSQL** across **3 standalone mobile-first web apps**.

## Quick Start (One Command — Works Without `.env` or Secret Keys)

```bash
docker compose up --build
```

- Starts a local **PostgreSQL 16** container automatically (no `.env` file needed).
- Starts cleanly even without `GEMINI_API_KEY` or PhonePe keys (every screen, menu, cart, kitchen KOT, owner billing, and tap workflow works immediately; voice features prompt when `GEMINI_API_KEY` is not set).

## Standalone Starting Links

| Interface | Starting URL | Purpose |
|---|---|---|
| **Customer QR Scanner & AI Waiter** | `http://localhost:3000` *(or `http://localhost:3001/?table=4`)* | Scan table QR or pick table, voice-first ordering in 8 Indian languages, continuous session cart, PhonePe / Pay at Counter billing |
| **Kitchen Voice Display (KDS)** | `http://localhost:3002` | Real-time incoming order announcements (Marathi/Hindi/English), hands-free voice stock & order controls, bilingual clarifications |
| **Owner Pocket ERP & Bills** | `http://localhost:3003` | Pending Bills confirmation at top of home screen, Bills & Paid Bills ledger, Lost-Demand Intelligence, menu & QR generator |
| **Backend API & Live WS Proxy** | `http://localhost:4000` | Express REST API, PostgreSQL transactions, `/ws` real-time sync, `/ws/live` Gemini Live audio proxy |

## Optional Environment Variables (`.env.example`)

Copy `.env.example` to `.env` if you want to enable Gemini Live voice, PhonePe UAT sandbox credentials, or an external Supabase Postgres DB:

```bash
cp .env.example .env
```
