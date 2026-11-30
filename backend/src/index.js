import express from 'express';
import cors from 'cors';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

import { initSchema } from './db.js';
import { seedIfEmpty } from './seed.js';
import { initWebSocket } from './ws.js';
import { refreshLiveCache } from './liveProxy.js';
import { router } from './routes.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Serve local food images reliably
app.use('/images', express.static(path.resolve(__dirname, '../public/images')));

app.use('/api', router);

app.use((err, _req, res, _next) => {
  console.error('[Backend Error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

const port = Number(process.env.BACKEND_PORT || 4000);
const server = http.createServer(app);
initWebSocket(server);

async function start() {
  await initSchema();
  await seedIfEmpty();
  // Pre-warm live voice cache so Start Order connects instantaneously
  refreshLiveCache().catch(() => {});
  server.listen(port, '0.0.0.0', () => {
    console.log(`RasaVoice Backend listening on http://0.0.0.0:${port}`);
    console.log(
      `Gemini Live Speech-to-Speech: ${process.env.GEMINI_API_KEY?.trim() ? 'CONFIGURED' : 'AWAITING GEMINI_API_KEY in .env'}`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start backend:', err);
  process.exit(1);
});

