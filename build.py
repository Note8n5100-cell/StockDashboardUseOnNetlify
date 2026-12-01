"""Netlify 建置腳本：讀取 stocks.json，產生 dist/index.html。
要增減股票只需修改 stocks.json（上市股票自動加 .TW，上櫃可寫 "suffix": "TWO"）。"""
import json
from pathlib import Path

root = Path(__file__).parent
stocks = json.loads((root / "stocks.json").read_text(encoding="utf-8"))
for s in stocks:
    s.setdefault("symbol", f'{s["code"]}.{s.get("suffix", "TW")}')

HTML = r"""<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>即時個股走勢</title>
<style>
  :root { --up:#ff4b3e; --down:#22c55e; --flat:#bbb; }
  * { box-sizing: border-box; }
  body { margin:0; background:#000; color:#fff; font-family:-apple-system,"PingFang TC","Noto Sans TC",sans-serif; }
  #fi { position:sticky; left:0; width:max-content; min-width:100vw; white-space:nowrap; padding:6px 12px; font-size:14px; line-height:1.6; font-weight:600; background:#111; border-bottom:1px solid #222; }
  #fi small { display:block; color:#999; font-weight:400; }
  #fi .gold { color:#facc15; }
  #fi .up { color:#ff4b3e; } #fi .down { color:#22c55e; }
  header { position:sticky; left:0; width:100vw; padding:10px 12px; display:flex; justify-content:space-between; font-size:13px; color:#999; }
  #grid { display:grid; grid-template-columns:repeat(5,minmax(160px,1fr)); min-width:840px; gap:4px; padding:0 4px 10px; }
  .card { display:flex; border:1px solid #222; background:#000; min-height:86px; }
  .info { width:46%; display:flex; flex-direction:column; }
  .head { display:flex; justify-content:space-between; align-items:center; padding:3px 6px; background:#333; font-size:15px; }
  .head small { color:#aaa; font-size:11px; }
  .price { flex:1; display:flex; align-items:center; justify-content:center; font-size:18px; font-weight:500; padding:1px 0; }
  .chg { display:flex; justify-content:space-around; padding:0 2px 3px; font-size:12px; }
  .chg .hot { color:#facc15 !important; font-weight:600; }
  .chg .hot2 { color:#ff69b4 !important; font-weight:800; }
  .up .price,.up .chg { color:var(--up); } .down .price,.down .chg { color:var(--down); } .flat .price,.flat .chg { color:var(--flat); }
  .limit.up .head { background:#a3231a; } .limit.up .price,.limit.up .chg { color:#fff; }
  .limit.down .head { background:#15803d; } .limit.down .price,.limit.down .chg { color:#fff; }
  .info { background:#000; } .limit.up .info { background:#6b140f; } .limit.down .info { background:#0f4a26; }
  .chart { flex:1; }
  svg { width:100%; height:100%; display:block; }
  @media (max-width:1500px) {
    .card { flex-direction:column; min-height:0; }
    .info { width:100%; }
    .chart { height:54px; }
  }
  .err { color:#f87; padding:8px; }
</style>
</head>
<body>
<div id="fi">買賣超、融資：載入中…</div>
<header><span>全球指數與台股即時走勢（每 15 秒更新）</span><span id="time">----/--/-- --:--:--</span></header>
<div id="grid"></div>
<script>
const STOCKS = __STOCKS__;
const SYMBOLS = STOCKS.map(s => s.symbol).join(",");
const grid = document.getElementById("grid");

grid.innerHTML = STOCKS.map(s => `
  <div class="card flat" id="c-${s.code}">
    <div class="info">
      <div class="head"><span>${s.name}</span><small>${s.code}</small></div>
      <div class="price">--</div>
      <div class="chg"><span>--</span><span>--</span></div>
    </div>
    <div class="chart"></div>
  </div>`).join("");

function sparkline(q) {
  const W = 220, H = 100, L = 14, R = 6, T = 6, B = 16;
  const start = q.start, end = q.end, prev = q.prev;
  const pts = q.t.map((t, i) => [t, q.c[i]]).filter(p => p[1] != null);
  let dev = Math.max(prev * 0.01, ...pts.map(p => Math.abs(p[1] - prev)));
  dev *= 1.1;
  const x = t => L + (t - start) / (end - start) * (W - L - R);
  const y = v => T + (1 - (v - (prev - dev)) / (2 * dev)) * (H - T - B);
  let g = "";
  const off = q.off ?? 28800;
  for (let k = Math.ceil((start + off) / 3600); k * 3600 - off <= end; k++) {
    const gx = x(k * 3600 - off);
    g += `<line x1="${gx}" y1="${T}" x2="${gx}" y2="${H - B}" stroke="#555" stroke-width="1"/>
          <text x="${gx}" y="${H - 3}" fill="#aaa" font-size="10" text-anchor="middle">${String(k % 24).padStart(2,"0")}</text>`;
  }
  const color = q.price > prev ? "#ff4b3e" : q.price < prev ? "#22c55e" : "#bbb";
  const path = pts.map((p, i) => (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join(" ");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <rect x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}" fill="none" stroke="#555"/>
    ${g}
    <line x1="${L}" x2="${W-R}" y1="${y(prev)}" y2="${y(prev)}" stroke="#3b82f6" stroke-width="1.5"/>
    <path d="${path}" fill="none" stroke="${color}" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
  </svg>`;
}

function render(q) {
  const el = document.getElementById("c-" + q.code);
  if (!el) return;
  if (q.error) { el.querySelector(".chart").innerHTML = `<div class="err">${q.error}</div>`; return; }
  const diff = q.price - q.prev, pct = diff / q.prev * 100;
  const dir = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  const limit = Math.abs(pct) >= 9.5 ? " limit" : "";
  el.className = `card ${dir}${limit}`;
  el.querySelector(".price").textContent = q.price.toFixed(2);
  const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "–";
  const sp = el.querySelectorAll(".chg span");
  sp[0].textContent = `${arrow} ${Math.abs(diff).toFixed(2)}`;
  sp[1].textContent = `${Math.abs(pct).toFixed(2)}%`;
  sp[1].classList.toggle("hot", Math.abs(pct) > 3);
  sp[1].classList.toggle("hot2", Math.abs(pct) > 6);
  el.querySelector(".chart").innerHTML = sparkline(q);
}

async function refresh() {
  try {
    const res = await fetch("/.netlify/functions/quotes?s=" + SYMBOLS);
    const data = await res.json();
    data.forEach(q => { const s = STOCKS.find(s => s.symbol === q.symbol); q.code = s.code; render(q); });
    const now = new Date(), tz = {timeZone:"Asia/Taipei"};
    document.getElementById("time").textContent =
      now.toLocaleDateString("zh-TW", {...tz, year:"numeric", month:"2-digit", day:"2-digit"}) + " " +
      now.toLocaleTimeString("zh-TW", {...tz, hour12:false});
  } catch (e) {
    document.getElementById("time").textContent = "連線失敗";
  }
}
refresh();
setInterval(refresh, 15000);

async function loadForeign() {
  const el = document.getElementById("fi");
  try {
    const d = await (await fetch("/.netlify/functions/foreign")).json();
    const md = s => String(s).replace(/(\d{4})(\d{2})(\d{2})/, "$2/$3");
    const f = (name, n) => {
      const v = n / 1e8, cls = v > 0 ? "up" : v < 0 ? "down" : "";
      return `${name}<span class="${cls}">${v.toFixed(2)}</span>`;
    };
    const rows = (d.days || []).map(x => {
      const p = [md(x.date)];
      if (x.inst) p.push(f("外資", x.inst.foreign), f("投信", x.inst.trust), f("自營", x.inst.dealer));
      if (x.margin) p.push(`融資餘額<span class="gold">${(x.margin.balance / 1e8).toFixed(2)}</span>`, f("融資增減", x.margin.change));
      return `<div>${p.join("　")}</div>`;
    });
    if (!rows.length) throw new Error("no data");
    el.innerHTML = `<small>近五個交易日　買賣超／融資（億元）</small>` + rows.join("");
  } catch (e) {
    el.textContent = "買賣超、融資：暫無資料";
  }
}
loadForeign();
setInterval(loadForeign, 300000);
</script>
</body>
</html>
"""

out = root / "dist"
out.mkdir(exist_ok=True)
html = HTML.replace("__STOCKS__", json.dumps(stocks, ensure_ascii=False))
(out / "index.html").write_text(html, encoding="utf-8")
print(f"已產生 {out/'index.html'}，共 {len(stocks)} 檔股票")
