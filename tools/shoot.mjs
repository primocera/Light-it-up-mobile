#!/usr/bin/env node
// Screenshot models (and the game) so they can be checked without playing.
//
//   npm run shoot                          every model, 4 angles, dusk
//   npm run shoot -- house ferret          only these kinds
//   npm run shoot -- house --lit --night 0.8
//   npm run shoot -- house --ref refs/ref-cabin-porch.png
//   npm run shoot -- --game                the real game on a phone screen
//   npm run shoot -- --game --frame 1      ...standing in front of house #1
//   npm run shoot -- house --elev 0.12 --zoom 1.3 --size 844x390   low, close, landscape
//   npm run shoot -- porchhouse --lights multi     strung with a strand
//   npm run shoot -- --list                list the kinds
//
// Output: shots/<kind>/<angle>.png plus shots/<kind>/sheet.png (all angles,
// and the --ref picture if given, side by side). Prints mesh / triangle counts.
// Uses a running dev server if SHOOT_URL is set, else starts Vite itself.
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join, extname } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const optNames = new Set(['night', 'ref', 'angles', 'size', 'frame', 'elev', 'zoom', 'lights']);
const kinds = args.filter((a, i) => !a.startsWith('--') && !optNames.has(args[i - 1]?.slice(2)));
const night = Number(opt('night', 0));
const angles = opt('angles', '35,125,215,305').split(',').map(Number);
const [W, H] = opt('size', '390x844').split('x').map(Number); // iPhone-sized portrait
const ref = opt('ref');

async function startServer() {
  if (process.env.SHOOT_URL) return { url: process.env.SHOOT_URL.replace(/\/$/, ''), stop() {} };
  const port = 5199;
  const url = `http://localhost:${port}`;
  const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const p = spawn(process.execPath, [vite, '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  let exited = null;
  p.on('exit', (c) => { exited = c; });
  for (let i = 0; ; i++) {
    if (exited !== null) throw new Error(`vite exited (${exited}); is port ${port} in use?`);
    if (i > 120) throw new Error('vite did not start in 30s');
    try { if ((await fetch(`${url}/preview.html`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  return { url, stop: () => p.kill() };
}

const dataUrl = (file) => {
  const type = extname(file).toLowerCase() === '.jpg' ? 'image/jpeg' : 'image/png';
  return `data:${type};base64,${readFileSync(file).toString('base64')}`;
};

/** Lay the shots (and the reference) out in a row and screenshot that page. */
async function sheet(browser, files, labels, out) {
  const page = await browser.newPage({ viewport: { width: 800, height: 700 } });
  const cells = files.map((f, i) => `<figure><img src="${dataUrl(f)}"><figcaption>${labels[i]}</figcaption></figure>`).join('');
  await page.setContent(`<style>body{margin:0;background:#111;display:flex;gap:6px;padding:6px;font:14px system-ui;color:#ddd}
    figure{margin:0;flex:none;display:flex;flex-direction:column;align-items:center}img{height:640px;width:auto}</style>${cells}`);
  await page.setViewportSize({ width: await page.evaluate(() => document.body.scrollWidth), height: 700 });
  await page.waitForLoadState('load');
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const server = await startServer();
try {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  if (flag('game')) {
    const dir = join(ROOT, 'shots', 'game');
    mkdirSync(dir, { recursive: true });
    await page.goto(`${server.url}/?night=${night}${opt('frame') ? `&frame=${opt('frame')}` : ''}`);
    await page.waitForTimeout(6000);
    const file = join(dir, `phone-night${night}.png`);
    await page.screenshot({ path: file });
    if (ref) await sheet(browser, [file, resolve(ref)], ['game', ref], join(dir, 'sheet.png'));
    console.log(`game -> ${file}`);
  } else {
    await page.goto(`${server.url}/preview.html?shot=1`);
    await page.waitForFunction(() => window.__stats);
    const all = await page.evaluate(() => [...document.querySelectorAll('#kind option')].map((o) => o.value));
    if (flag('list')) { console.log(all.join('\n')); process.exit(0); }
    const todo = kinds.length ? kinds : all;
    for (const k of todo) {
      if (!all.includes(k)) { console.warn(`unknown kind "${k}" (try --list)`); continue; }
      const dir = join(ROOT, 'shots', k.replace(':', '-'));
      mkdirSync(dir, { recursive: true });
      const files = [];
      for (const a of angles) {
        const q = new URLSearchParams({ kind: k, angle: a, night, shot: 1 });
        if (flag('lit')) q.set('lit', 1);
        if (opt('elev')) q.set('elev', opt('elev'));
        if (opt('zoom')) q.set('zoom', opt('zoom'));
        if (opt('lights')) q.set('lights', opt('lights'));
        await page.goto(`${server.url}/preview.html?${q}`);
        await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
        const file = join(dir, `${a}${flag('lit') ? '-lit' : ''}.png`);
        await page.screenshot({ path: file });
        files.push(file);
      }
      const stats = await page.evaluate(() => window.__stats);
      const labels = angles.map((a) => `${a}°`);
      if (ref && existsSync(resolve(ref))) { files.push(resolve(ref)); labels.push(`ref: ${ref}`); }
      await sheet(browser, files, labels, join(dir, 'sheet.png'));
      console.log(`${k}: ${stats.meshes} meshes, ${stats.triangles} tris -> ${join(dir, 'sheet.png')}`);
    }
  }
  if (errors.length) console.warn(`page errors:\n  ${[...new Set(errors)].join('\n  ')}`);
} finally {
  await browser.close();
  server.stop();
}
