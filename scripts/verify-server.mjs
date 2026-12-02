import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const server = spawn('npx.cmd', ['tsx', 'server/index.ts'], {
  cwd: rootDir,
  shell: true,
  env: { ...process.env, PORT: '3459' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

server.stderr.on('data', (d) => process.stderr.write(d));

async function waitForServer(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server did not start in time');
}

try {
  await waitForServer('http://127.0.0.1:3459/api/health');

  // 1. HTML index served
  const htmlRes = await fetch('http://127.0.0.1:3459/');
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert(html.includes('اقلیم‌یار معماری'), 'Built HTML should include Persian title');

  // 2. Search API (Persian city)
  const searchRes = await fetch(
    `http://127.0.0.1:3459/api/stations/search?q=${encodeURIComponent('یزد')}`
  );
  assert.equal(searchRes.status, 200);
  const searchJson = await searchRes.json();
  assert(searchJson.results.length > 0, 'Should return results for Yazd');
  const offlineYazd = searchJson.results.find((r) => r.id.startsWith('offline:')) ?? searchJson.results[0];

  // 3. Analyze station API
  const analyzeRes = await fetch('http://127.0.0.1:3459/api/analyze/station', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      stationId: offlineYazd.id,
      cityFa: 'یزد',
      comfortModel: 'california_2013',
      aspectRatio: 1.6,
    }),
  });
  assert.equal(analyzeRes.status, 200);
  const analyzeJson = await analyzeRes.json();
  assert(analyzeJson.sessionId, 'Should return sessionId');
  assert.equal(analyzeJson.analysis.strategies.length, 16);

  // 4. Shading Calculator API
  const shadeRes = await fetch('http://127.0.0.1:3459/api/shading/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sessionId: analyzeJson.sessionId,
      input: {
        facadeAzimuthDeg: 180,
        windowHeightM: 1.8,
        windowWidthM: 2.0,
        headGapM: 0.2,
      },
    }),
  });
  assert.equal(shadeRes.status, 200);
  const shadeJson = await shadeRes.json();
  assert(shadeJson.recommendedOverhangDepthM > 0.5);

  // 5. EPW File Download API
  const dlRes = await fetch(
    `http://127.0.0.1:3459/api/epw/${analyzeJson.sessionId}/download`
  );
  assert.equal(dlRes.status, 200);
  const epwText = await dlRes.text();
  assert(epwText.startsWith('LOCATION,Yazd'), 'Downloaded file should be valid EPW');

  console.log(
    `[OK] End-to-End Server Verification Passed! ` +
      `Yazd Passive=${analyzeJson.analysis.summary.passiveAchievablePercent}%, ` +
      `OptimalAz=${analyzeJson.analysis.orientation.bestMainFacadeAzimuthDeg}°, ` +
      `SouthOverhang=${Math.round(shadeJson.recommendedOverhangDepthM * 100)}cm, ` +
      `EPWSize=${epwText.length} bytes`
  );
} finally {
  server.kill();
}
