import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve('public'), port = process.env.PORT || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
});
let p0 = +port;
srv.on('error', e => { if (e.code === 'EADDRINUSE') { console.log(`port ${p0} busy, trying ${p0 + 1}`); srv.listen(++p0); } else throw e; });
srv.on('listening', () => console.log('http://localhost:' + p0));
srv.listen(p0);
