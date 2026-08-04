// CastEyes 静态服务器：双击 start.bat 启动，端口 8090
const http = require('http');
const fs = require('fs');
const path = require('path');
const dir = __dirname;

const server = http.createServer((req, res) => {
  const file = path.join(dir, req.url.split('?')[0] === '/' ? '/CastEyes.html' : req.url.split('?')[0]);
  if (!file.startsWith(dir)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(file);
    const mime = { '.html':'text/html;charset=utf-8','.js':'application/javascript;charset=utf-8','.css':'text/css','.stl':'application/octet-stream','.json':'application/json' };
    // Force no-cache for HTML
    const headers = { 'Content-Type': mime[ext]||'application/octet-stream', 'Access-Control-Allow-Origin': '*' };
    if (ext === '.html') { headers['Cache-Control'] = 'no-store, max-age=0'; headers['Pragma'] = 'no-cache'; }
    res.writeHead(200, headers);
    res.end(data);
  });
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error('[CastEyes] Port 8090 is already in use! Close the old CastEyes server window, then double-click start.bat again.');
  else console.error('[CastEyes] Server error: ' + e.message);
  process.exit(1);
});
server.listen(8090, () => console.log('[CastEyes] Server started: http://localhost:8090/CastEyes.html'));
