// 好厝邊日曆檢查：把網頁的時鐘撥到每一天（台灣時間），比對日期、星期、民國年和節氣字樣。
// 節氣的正確答案不用網頁自己的表，而是用 astronomy-engine 即時算太陽黃經，
// 並先拿中央氣象署 2027 年曆核對天文計算。任何一天不對就失敗。
// 用法：node tests/check_hochhupinn_calendar.mjs [起始年] [結束年]
import { chromium } from 'playwright';
import * as A from 'astronomy-engine';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PAGE = 'file://' + path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../hochhupinn/index.html');
const Y0 = +(process.argv[2] || 2026), Y1 = +(process.argv[3] || 2027);
const TN = ['小寒','大寒','立春','雨水','驚蟄','春分','清明','穀雨','立夏','小滿','芒種','夏至','小暑','大暑','立秋','處暑','白露','秋分','寒露','霜降','立冬','小雪','大雪','冬至'];
// 中央氣象署《2027 年曆》https://www.cwa.gov.tw/Data/astronomy/2027cal.pdf
const CWA = { 2027: [105,120,204,219,306,321,405,420,506,521,606,621,707,723,808,823,908,923,1008,1023,1107,1122,1207,1222] };

const key = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function termDates(y) { // 台灣時間（UTC+8）的節氣日期
  return TN.map((n, i) => {
    const t = A.SearchSunLongitude((285 + 15 * i) % 360, new Date(Date.UTC(y, Math.floor(i / 2), 1) - 5 * 864e5), 40);
    const tp = new Date(t.date.getTime() + 8 * 3600e3);
    return { y, m: tp.getUTCMonth() + 1, d: tp.getUTCDate(), n };
  });
}
const errors = [];
for (const [y, list] of Object.entries(CWA)) termDates(+y).forEach((t, i) => {
  if (t.m * 100 + t.d !== list[i]) errors.push(`天文計算和氣象署不一致：${y} ${t.n} ${t.m}/${t.d} vs ${list[i]}`);
});
const terms = [];
for (let y = Y0 - 1; y <= Y1 + 1; y++) terms.push(...termDates(y));
const termOn = new Map(terms.map(t => [key(t.y, t.m, t.d), t]));

function expected(y, m, d) {
  const today = Date.UTC(y, m - 1, d), at = t => Date.UTC(t.y, t.m - 1, t.d);
  let k = 0; while (at(terms[k + 1]) <= today) k++;
  const cur = terms[k], next = terms[k + 1];
  if (at(cur) === today) return { exact: true, name: cur.n };
  if (at(next) === today + 864e5) return { text: `明天就是${next.n}` };
  return { text: `${cur.n}過了，${next.m}/${next.d} 是${next.n}` };
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ timezoneId: 'Asia/Taipei', locale: 'zh-TW' });
await ctx.route(/^https?:/, r => r.abort());
const page = await ctx.newPage();
await page.clock.install();
let n = 0;
for (let t = Date.UTC(Y0, 0, 1); t <= Date.UTC(Y1, 11, 31); t += 864e5) {
  const dt = new Date(t), y = dt.getUTCFullYear(), m = dt.getUTCMonth() + 1, d = dt.getUTCDate();
  await page.clock.setFixedTime(new Date(t + 1 * 3600e3)); // 台灣時間早上 9 點
  await page.goto(PAGE);
  const got = await page.evaluate(() => Object.fromEntries(['ym','roc','dd','wk','term'].map(id => [id, document.getElementById(id).textContent])));
  const tag = key(y, m, d), bad = s => errors.push(`${tag}：${s}`);
  if (got.ym !== `${y} 年 ${m} 月`) bad(`年月寫成「${got.ym}」`);
  if (got.roc !== `民國 ${y - 1911} 年`) bad(`民國年寫成「${got.roc}」`);
  if (got.dd !== String(d)) bad(`日期寫成「${got.dd}」`);
  const wk = '星期' + '日一二三四五六'[dt.getUTCDay()];
  if (got.wk !== wk) bad(`星期寫成「${got.wk}」，應為${wk}`);
  const e = expected(y, m, d);
  if (e.exact) { if (!got.term.startsWith(`今天${e.name}`)) bad(`今天是${e.name}，卻寫「${got.term}」`); }
  else if (got.term !== e.text) bad(`節氣寫「${got.term}」，應為「${e.text}」`);
  if (!termOn.has(tag) && /今天|吃碗湯圓/.test(got.term)) bad(`不是節氣當天卻寫「${got.term}」`);
  n++;
}
await browser.close();
if (errors.length) { console.error(`共 ${errors.length} 個錯誤（檢查了 ${n} 天）：\n` + errors.slice(0, 60).join('\n')); process.exit(1); }
console.log(`通過：${Y0}–${Y1} 共 ${n} 天的日期、星期、民國年和節氣字樣都正確。`);
