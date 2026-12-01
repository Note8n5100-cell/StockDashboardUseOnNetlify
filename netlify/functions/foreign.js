// Netlify Function：證交所資料，回傳最近 5 個交易日（新到舊）
//  1) 三大法人買賣金額統計表（BFI82U）：外資、投信、自營商買賣差額（收盤後約 14:30～15:00 更新）
//  2) 信用交易統計（MI_MARGN）：融資金額今日餘額與增減（通常晚上才更新）
// 當天資料還沒公布時，該日兩項都查不到，會自動略過並往前找。
const UA = "Mozilla/5.0 (compatible; StockDashboard/1.0)";
const num = s => Number(String(s).replace(/,/g, ""));
const cache = new Map(); // 過去日期的資料不會再變，快取起來減少對證交所的請求（函式暖機期間有效）

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: ctl.signal });
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function institutions(d) {
  const j = await getJson(`https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&dayDate=${d}&response=json`);
  if (j.stat !== "OK") throw new Error(j.stat || "no data");
  const diff = pred => j.data.filter(x => pred(String(x[0]))).reduce((a, x) => a + num(x[3]), 0);
  const foreign = diff(n => n.startsWith("外資及陸資")); // 不含外資自營商
  const trust = diff(n => n === "投信");
  const dealer = diff(n => n.startsWith("自營商"));     // 自行買賣 + 避險
  if (![foreign, trust, dealer].every(Number.isFinite)) throw new Error("parse error");
  return { foreign, trust, dealer };
}

async function margin(d) {
  const j = await getJson(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${d}&selectType=MS&response=json`);
  if (j.stat !== "OK") throw new Error(j.stat || "no data");
  const sets = (j.tables || []).map(t => ({ fields: t.fields || [], data: t.data || [] }));
  if (j.creditList) sets.push({ fields: j.creditFields || [], data: j.creditList }); // 舊格式
  for (const s of sets) {
    const row = s.data.find(x => String(x[0]).startsWith("融資金額")); // 單位：仟元
    if (!row) continue;
    const iPrev = s.fields.indexOf("前日餘額"), iToday = s.fields.indexOf("今日餘額");
    const prev = num(row[iPrev >= 0 ? iPrev : 4]), today = num(row[iToday >= 0 ? iToday : 5]);
    if (!Number.isFinite(prev) || !Number.isFinite(today)) continue;
    return { balance: today * 1000, change: (today - prev) * 1000 }; // 換算成元
  }
  throw new Error("margin row not found");
}

async function fetchDay(d, isToday) {
  if (cache.has(d)) return cache.get(d);
  const [a, b] = await Promise.allSettled([institutions(d), margin(d)]);
  const inst = a.status === "fulfilled" ? a.value : null;
  const mg = b.status === "fulfilled" ? b.value : null;
  const res = inst || mg ? { date: d, inst, margin: mg } : null; // 兩項都沒有 = 非交易日或尚未公布
  if (!isToday && inst && mg) cache.set(d, res);               // 兩項齊全的過去日期才快取
  else if (!isToday && !inst && !mg) cache.set(d, null);       // 過去的休市日
  return res;
}

const ymd = dt => dt.toISOString().slice(0, 10).replace(/-/g, "");

exports.handler = async () => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" };
  const now = new Date(Date.now() + 8 * 3600 * 1000); // 台北時間（用 UTC 欄位讀取）
  const today = ymd(now);
  const cands = [];
  for (let i = 0; i < 16; i++) {
    const dt = new Date(now.getTime() - i * 86400000);
    if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) continue; // 跳過週末
    cands.push(ymd(dt));
  }
  const days = [];
  for (let i = 0; i < cands.length && days.length < 5; i += 4) {
    const res = await Promise.all(cands.slice(i, i + 4).map(d => fetchDay(d, d === today)));
    for (const r of res) if (r && days.length < 5) days.push(r);
  }
  return { statusCode: 200, headers, body: JSON.stringify({ days }) };
};
