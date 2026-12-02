import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import type { ComfortModelId, EpwData, ShadingCalculationInput } from '../shared/types.ts';
import { analyzeEpwClimate } from '../shared/climateEngine.ts';
import { serializeEpw } from '../shared/epwParser.ts';
import { calculateWindowShading, computeSolarPosition } from '../shared/solarGeometry.ts';
import {
  loadStationEpw,
  parseUploadedEpwFile,
  searchStations,
} from './epwFinder.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '0.0.0.0';

app.use(express.json({ limit: '25mb' }));

const sessionStore = new Map<string, EpwData>();
const MAX_SESSIONS = 25;

function storeSession(epw: EpwData): string {
  const id = crypto.randomBytes(8).toString('hex');
  if (sessionStore.size >= MAX_SESSIONS) {
    const firstKey = sessionStore.keys().next().value;
    if (firstKey) sessionStore.delete(firstKey);
  }
  sessionStore.set(id, epw);
  return id;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, engine: 'Climate Architect — Climate Consultant 6.0 Engine v2' });
});

app.get('/api/stations/search', async (req, res) => {
  try {
    const q = String(req.query.q || '');
    const data = await searchStations(q);
    res.json(data);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطا در جستجوی ایستگاه‌های هواشناسی' });
  }
});

app.post('/api/analyze/station', async (req, res) => {
  try {
    const {
      stationId,
      epwUrl,
      cityFa,
      comfortModel = 'california_2013',
      aspectRatio = 1.6,
    } = req.body as {
      stationId: string;
      epwUrl?: string;
      cityFa?: string;
      comfortModel?: ComfortModelId;
      aspectRatio?: number;
    };

    if (!stationId) {
      res.status(400).json({ error: 'شناسه ایستگاه ارسال نشده است.' });
      return;
    }

    const epw = await loadStationEpw(stationId, epwUrl, cityFa);
    const sessionId = storeSession(epw);
    const analysis = analyzeEpwClimate(epw, comfortModel, aspectRatio);

    res.json({ sessionId, analysis });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطا در دانلود یا تحلیل فایل EPW' });
  }
});

app.post('/api/analyze/upload', (req, res) => {
  try {
    const {
      filename,
      contentBase64,
      comfortModel = 'california_2013',
      aspectRatio = 1.6,
    } = req.body as {
      filename: string;
      contentBase64: string;
      comfortModel?: ComfortModelId;
      aspectRatio?: number;
    };

    if (!filename || !contentBase64) {
      res.status(400).json({ error: 'فایل EPW معتبر ارسال نشده است.' });
      return;
    }

    const epw = parseUploadedEpwFile(filename, contentBase64);
    const sessionId = storeSession(epw);
    const analysis = analyzeEpwClimate(epw, comfortModel, aspectRatio);

    res.json({ sessionId, analysis });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'خطا در خواندن فایل EPW آپلودشده' });
  }
});

app.post('/api/analyze/recompute', (req, res) => {
  try {
    const {
      sessionId,
      comfortModel = 'california_2013',
      aspectRatio = 1.6,
    } = req.body as {
      sessionId: string;
      comfortModel?: ComfortModelId;
      aspectRatio?: number;
    };

    const epw = sessionStore.get(sessionId);
    if (!epw) {
      res.status(404).json({ error: 'نشست فایل EPW منقضی شده است؛ لطفاً شهر را دوباره انتخاب کنید.' });
      return;
    }

    const analysis = analyzeEpwClimate(epw, comfortModel, aspectRatio);
    res.json({ sessionId, analysis });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطا در بازمحاسبه تحلیل' });
  }
});

app.post('/api/shading/calculate', (req, res) => {
  try {
    const { sessionId, input } = req.body as {
      sessionId: string;
      input: ShadingCalculationInput;
    };

    const epw = sessionStore.get(sessionId);
    if (!epw) {
      res.status(404).json({ error: 'نشست فایل EPW یافت نشد.' });
      return;
    }

    const solarPositions = epw.records.map((r) =>
      computeSolarPosition(
        r.month,
        r.day,
        r.hour,
        epw.location.latitude,
        epw.location.longitude,
        epw.location.timezone
      )
    );

    const result = calculateWindowShading(input, epw.records, solarPositions, epw.location);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'خطا در محاسبه سایه‌بان' });
  }
});

app.get('/api/epw/:sessionId/download', (req, res) => {
  const epw = sessionStore.get(req.params.sessionId);
  if (!epw) {
    res.status(404).send('EPW session not found');
    return;
  }

  const safeName = (epw.location.city || 'weather').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const epwText = serializeEpw(epw);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.epw"`);
  res.send(epwText);
});

// Serve production Vite build if present
const distDir = path.resolve(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

function getLanIps(): string[] {
  const ips: string[] = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

app.listen(PORT, HOST, () => {
  console.log(`\n=============================================================`);
  console.log(`  EqleemYar (Climate Architect) — Climate Consultant 6.0`);
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const ip of getLanIps()) {
    console.log(`  Network: http://${ip}:${PORT}  (Share on same Wi-Fi/LAN)`);
  }
  console.log(`=============================================================\n`);
});
