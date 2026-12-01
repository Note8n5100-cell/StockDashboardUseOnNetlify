// Netlify Function：證交所「三大法人買賣金額統計表」，取外資、投信、自營商的買賣差額
// 資料通常在收盤後約 14:30～15:00 才更新；沒指定日期時回傳最新一個交易日。
const UA = "Mozilla/5.0 (compatible; StockDashboard/1.0)";
const num = s => Number(String(s).replace(/,/g, ""));

exports.handler = async () => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=300" };
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch("https://www.twse.com.tw/rwd/zh/fund/BFI82U?type=day&response=json",
      { headers: { "User-Agent": UA }, signal: ctl.signal });
    clearTimeout(timer);
    const j = await r.json();
    if (j.stat !== "OK") throw new Error(j.stat || "no data");
    const rows = j.data;
    const diff = pred => rows.filter(x => pred(String(x[0]))).reduce((a, x) => a + num(x[3]), 0);
    const foreign = diff(n => n.startsWith("外資及陸資")); // 不含外資自營商
    const trust = diff(n => n === "投信");
    const dealer = diff(n => n.startsWith("自營商"));     // 自行買賣 + 避險
    if (![foreign, trust, dealer].every(Number.isFinite)) throw new Error("parse error");
    return { statusCode: 200, headers, body: JSON.stringify({ date: j.date, foreign, trust, dealer }) };
  } catch (e) {
    return { statusCode: 200, headers, body: JSON.stringify({ error: String(e.message || e) }) };
  }
};
