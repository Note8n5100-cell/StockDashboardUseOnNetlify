// Netlify Function：證交所資料
//  1) 三大法人買賣金額統計表（BFI82U）：外資、投信、自營商買賣差額（收盤後約 14:30～15:00 更新）
//  2) 信用交易統計（MI_MARGN）：融資金額今日餘額與增減（通常晚上才更新，日期可能比三大法人晚一天）
// 沒指定日期時，兩者都回傳最新一個交易日。兩項各自獨立，一項失敗不影響另一項。
const UA = "Mozilla/5.0 (compatible; StockDashboard/1.0)";
const num = s => Number(String(s).replace(/,/g, ""));

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: ctl.signal });
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function institutions() {
  const j = await getJson("https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&response=json");
  if (j.stat !== "OK") throw new Error(j.stat || "no data");
  const diff = pred => j.data.filter(x => pred(String(x[0]))).reduce((a, x) => a + num(x[3]), 0);
  const foreign = diff(n => n.startsWith("外資及陸資")); // 不含外資自營商
  const trust = diff(n => n === "投信");
  const dealer = diff(n => n.startsWith("自營商"));     // 自行買賣 + 避險
  if (![foreign, trust, dealer].every(Number.isFinite)) throw new Error("parse error");
  return { date: j.date, foreign, trust, dealer };
}

async function margin() {
  const j = await getJson("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?selectType=MS&response=json");
  if (j.stat !== "OK") throw new Error(j.stat || "no data");
  const sets = (j.tables || []).map(t => ({ fields: t.fields || [], data: t.data || [] }));
  if (j.creditList) sets.push({ fields: j.creditFields || [], data: j.creditList }); // 舊格式
  for (const s of sets) {
    const row = s.data.find(x => String(x[0]).startsWith("融資金額")); // 單位：仟元
    if (!row) continue;
    const iPrev = s.fields.indexOf("前日餘額"), iToday = s.fields.indexOf("今日餘額");
    const prev = num(row[iPrev >= 0 ? iPrev : 4]), today = num(row[iToday >= 0 ? iToday : 5]);
    if (!Number.isFinite(prev) || !Number.isFinite(today)) continue;
    return { date: j.date, balance: today * 1000, change: (today - prev) * 1000 }; // 換算成元
  }
  throw new Error("margin row not found");
}

exports.handler = async () => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" };
  const [a, b] = await Promise.allSettled([institutions(), margin()]);
  return { statusCode: 200, headers, body: JSON.stringify({
    inst: a.status === "fulfilled" ? a.value : null,
    margin: b.status === "fulfilled" ? b.value : null,
  }) };
};
