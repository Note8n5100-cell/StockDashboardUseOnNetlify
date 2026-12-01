// Netlify Function：證交所「三大法人買賣金額統計表」，取外資及陸資（不含外資自營商）買賣差額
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
    const row = j.data.find(x => String(x[0]).startsWith("外資及陸資"));
    if (!row) throw new Error("row not found");
    return { statusCode: 200, headers, body: JSON.stringify({
      date: j.date, buy: num(row[1]), sell: num(row[2]), foreign: num(row[3]) }) };
  } catch (e) {
    return { statusCode: 200, headers, body: JSON.stringify({ error: String(e.message || e) }) };
  }
};
