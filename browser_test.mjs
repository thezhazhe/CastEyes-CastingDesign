// 无头浏览器真实测试：加载页面 + 模拟点击收款码 lightbox + 字体/加载检查
import { spawn } from 'child_process';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const CDP_PORT = 9223;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(url); if (r.ok) return true; } catch (e) {}
    await wait(250);
  }
  throw new Error('server not reachable: ' + url);
}
async function getWsUrl() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      if (r.ok) { const list = await r.json(); const page = list.find((t) => t.type === 'page'); if (page) return page.webSocketDebuggerUrl; }
    } catch (e) {}
    await wait(200);
  }
  throw new Error('CDP not reachable on port ' + CDP_PORT);
}

// 若 8090 已有服务（例如正在用打包好的 CastEyes.exe 提供服务），则复用，不再自起 dev 服务器
let server = null;
try { const r = await fetch('http://localhost:8090/CastEyes.html'); if (!r.ok) throw new Error('not 200'); }
catch (e) { server = spawn(process.execPath, ['serve_direct.js'], { stdio: 'ignore' }); }
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, '--disable-gpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-first-run', '--disable-extensions', `--user-data-dir=${process.cwd()}/_edge_profile`, 'about:blank'], { stdio: 'ignore' });

let ws = null;
try {
  await waitForServer('http://localhost:8090/CastEyes.html');
  const wsUrl = await getWsUrl();
  ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map(); let exceptions = [];
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id; pending.set(i, { resolve, reject });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') { exceptions.push(m.params.exceptionDetails.text); }
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://localhost:8090/CastEyes.html' });
  await wait(3000); // 等模块加载 + 场景初始化

  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result.value; };

  const r = {};
  r.pageTitle = await evalJs('document.title');
  r.hasCanvas = await evalJs(`!!document.querySelector('canvas')`);
  r.supportPage = await evalJs(`!!document.getElementById('p-sp') && !!document.getElementById('p-sp').querySelector('img[onclick*="openQR"]')`);
  r.openQRDefined = await evalJs(`typeof window.openQR==='function'`);
  r.closeQRDefined = await evalJs(`typeof window.closeQR==='function'`);
  // 1) 点击照片 → 应放大
  await evalJs(`document.querySelector('img[onclick*="openQR"]').click()`);
  await wait(250);
  r.afterClick_qrShown = await evalJs(`document.getElementById('qrBox').classList.contains('act')`);
  r.afterClick_imgVisible = await evalJs(`getComputedStyle(document.getElementById('qrImg')).display!=='none'`);
  r.afterClick_zIndex = await evalJs(`getComputedStyle(document.getElementById('qrBox')).zIndex`);
  // 2) 点击遮罩 → 应关闭
  await evalJs(`document.getElementById('qrBox').click()`);
  await wait(250);
  r.afterBackdrop_qrClosed = await evalJs(`!document.getElementById('qrBox').classList.contains('act')`);
  // 3) 重开 + Esc → 应关闭
  await evalJs(`document.querySelector('img[onclick*="openQR"]').click()`);
  await wait(200);
  r.afterReopen_qrShown = await evalJs(`document.getElementById('qrBox').classList.contains('act')`);
  await evalJs(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))`);
  await wait(200);
  r.afterEsc_qrClosed = await evalJs(`!document.getElementById('qrBox').classList.contains('act')`);
  // 4) 字体/加载检查
  r.googleFontLinks = await evalJs(`[...document.querySelectorAll('link')].filter(l=>l.href.includes('fonts.googleapis')).length`);
  r.qrImgLoaded = await evalJs(`document.getElementById('qrImg').complete && document.getElementById('qrImg').naturalWidth>0`);
  r.runtimeExceptions = exceptions.length;
  // 5) 冒口计算端到端冒烟：case1 Mc=10 球铁 圆柱 → ⌀66×H66 f=1.10 MrN=11.00 Vr=225.8 颈⌀40 61%
  await evalJs(`document.querySelector('.st[data-p="rs"]').click()`);
  await wait(300);
  r.tabRsActive = await evalJs(`document.getElementById('p-rs').classList.contains('act')`);
  await evalJs(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);if(e)e.value=String(v)};set('rmc','10');set('rmat','球铁');set('rsh','cyl');set('rhd','1');set('reff','14');set('rneck','1');document.getElementById('rmc').dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await wait(350);
  const rR = await evalJs(`document.getElementById('rR').innerText`);
  r.calcR_hasOutput = typeof rR === 'string' && rR.includes('推荐冒口');
  r.calcR_D66H66 = rR.includes('⌀66') && rR.includes('H66');
  r.calcR_f110 = rR.includes('1.10');
  r.calcR_MrN1100 = rR.includes('11.00');
  r.calcR_Vr2258 = rR.includes('225.8');
  r.calcR_neck40 = rR.includes('⌀40');
  r.calcR_neckPct61 = rR.includes('61%');
  r.calcR_noNaN = !rR.includes('NaN');
  // 5b) 冒口报告生成冒烟
  await evalJs(`document.getElementById('rptRB').click()`);
  await wait(300);
  r.rptR_opened = await evalJs(`document.getElementById('mdBox').classList.contains('act')`);
  r.rptR_hasContent = await evalJs(`document.getElementById('mdBody').innerText.length>100`);
  await evalJs(`document.getElementById('mdBox').classList.remove('act')`);
  // 6) 浇注计算端到端冒烟：cpw=40 cyr=75 cav=1 → G=53.3 Kg
  await evalJs(`document.querySelector('.st[data-p="cs"]').click()`);
  await wait(300);
  r.tabCsActive = await evalJs(`document.getElementById('p-cs').classList.contains('act')`);
  await evalJs(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);if(e)e.value=String(v)};set('cpw','40');set('cyr','75');set('ccav','1');document.getElementById('cpw').dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
  await wait(350);
  const cR = await evalJs(`document.getElementById('cR').innerText`);
  r.calcC_hasOutput = typeof cR === 'string' && cR.includes('浇注系统计算');
  r.calcC_G533 = cR.includes('53.3');
  r.calcC_noNaN = !cR.includes('NaN');
  // 6b) 浇注报告生成冒烟
  await evalJs(`document.getElementById('rptCB').click()`);
  await wait(300);
  r.rptC_opened = await evalJs(`document.getElementById('mdBox').classList.contains('act')`);
  r.rptC_hasContent = await evalJs(`document.getElementById('mdBody').innerText.length>100`);

  const expect = {
    pageTitle: (v) => typeof v === 'string' && v.includes('CastEyes'),
    hasCanvas: (v) => v === true,
    supportPage: (v) => v === true,
    openQRDefined: (v) => v === true,
    closeQRDefined: (v) => v === true,
    afterClick_qrShown: (v) => v === true,
    afterClick_imgVisible: (v) => v === true,
    afterClick_zIndex: (v) => String(v) === '700',
    afterBackdrop_qrClosed: (v) => v === true,
    afterReopen_qrShown: (v) => v === true,
    afterEsc_qrClosed: (v) => v === true,
    googleFontLinks: (v) => v === 0,
    qrImgLoaded: (v) => v === true,
    runtimeExceptions: (v) => v === 0,
    tabRsActive: (v) => v === true,
    calcR_hasOutput: (v) => v === true,
    calcR_D66H66: (v) => v === true,
    calcR_f110: (v) => v === true,
    calcR_MrN1100: (v) => v === true,
    calcR_Vr2258: (v) => v === true,
    calcR_neck40: (v) => v === true,
    calcR_neckPct61: (v) => v === true,
    calcR_noNaN: (v) => v === true,
    rptR_opened: (v) => v === true,
    rptR_hasContent: (v) => v === true,
    tabCsActive: (v) => v === true,
    calcC_hasOutput: (v) => v === true,
    calcC_G533: (v) => v === true,
    calcC_noNaN: (v) => v === true,
    rptC_opened: (v) => v === true,
    rptC_hasContent: (v) => v === true,
  };
  let ok = true;
  for (const [k, v] of Object.entries(r)) {
    const pass = expect[k] ? expect[k](v) : v === true;
    if (!pass) ok = false;
    console.log((pass ? '✅ ' : '❌ ') + k + ' = ' + JSON.stringify(v));
  }
  console.log(ok ? '\n=== 浏览器真实测试全部通过 ===' : '\n=== 浏览器测试有失败 ===');
  process.exitCode = ok ? 0 : 1;
} catch (err) {
  console.error('❌ 浏览器测试异常:', err.message);
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) {}
  edge.kill(); if (server) server.kill();
}
