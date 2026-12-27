// 静的配信 + WebSocket 中継。 PORT=8080 npm start
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { WebSocketServer } from 'ws';

const ROOT = fileURLToPath(new URL('../public/', import.meta.url));
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const MAX_ROOM = 12, MAX_MSG = 2048, RATE = 45;

export function start(port = 0, host = '0.0.0.0') {
  const http = createServer(async (req, res) => {
    let path; try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (path === '/net-info') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end('{"ws":true}'); return; }
    const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
    if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep) || path.includes('\0')) { res.writeHead(403).end(); return; }
    try { if (!(await stat(file)).isFile()) throw 0; res.writeHead(200, { 'content-type': TYPE[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }).end(await readFile(file)); } catch { res.writeHead(404).end('not found'); }
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG }), rooms = new Map(); let seq = 0;
  http.on('upgrade', (req, sock, head) => { let u; try { u = new URL(req.url, 'http://x'); } catch { sock.destroy(); return; } if (u.pathname !== '/ws') { sock.destroy(); return; } wss.handleUpgrade(req, sock, head, (ws) => enter(ws, (u.searchParams.get('room') || 'lobby').replace(/[^a-z0-9-]/g, '').slice(0, 16) || 'lobby')); });
  function enter(ws, name) {
    let room = rooms.get(name); if (!room) rooms.set(name, (room = new Map()));
    ws.on('error', () => {}); if (room.size >= MAX_ROOM) { ws.close(4001, 'full'); return; }
    const id = 'p' + (++seq).toString(36); let budget = RATE, at = Date.now(), last = null; room.set(id, ws); ws.alive = true;
    const cast = (m) => { for (const [k, o] of room) if (k !== id && o.readyState === 1 && o.bufferedAmount < 65536) o.send(m); };
    for (const o of room.values()) if (o !== ws && o.last) ws.send(o.last);
    ws.on('pong', () => (ws.alive = true));
    ws.on('message', (buf, bin) => { const now = Date.now(); budget = Math.min(RATE, budget + (now - at) / 1000 * RATE); at = now; if (bin || budget < 1) return; budget--; let d; try { d = JSON.parse(buf); } catch { return; } if (!d || typeof d !== 'object' || Array.isArray(d)) return; last = JSON.stringify({ i: id, d }); ws.last = last; cast(last); });
    ws.on('close', () => { room.delete(id); cast(JSON.stringify({ x: id })); if (!room.size) rooms.delete(name); });
  }
  const beat = setInterval(() => wss.clients.forEach((w) => { if (!w.alive) return w.terminate(); w.alive = false; w.ping(); }), 15000); beat.unref();
  return new Promise((ok) => http.listen(port, host, () => ok({ port: http.address().port, close: () => { clearInterval(beat); wss.clients.forEach((c) => c.terminate()); http.close(); } })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start(+process.env.PORT || 8080); console.log(`夕凪ドライブ: http://localhost:${s.port}`);
  for (const l of Object.values(networkInterfaces()).flat()) if (l.family === 'IPv4' && !l.internal) console.log(`  同じ Wi-Fi の人はこちら: http://${l.address}:${s.port}`);
}
