/**
 * 12sign 八字排盘引擎封装(本地计算,零网络请求)
 *
 * 历法内核:lunar-javascript(公历/农历互转、节气、干支、起运)
 * 口径对齐占星网(12sign.top):
 *   - 月柱按节气交接时刻划分(不看农历初一)
 *   - 真太阳时 = 钟表时间 + 经度差(每度约4分钟) + 均时差(全年约 -14~+16 分钟)
 *   - 晚子时(23:00 后)日柱"算当天/算次日"可切换
 *   - 大运:阳男阴女顺排、阴男阳女逆排,三天折一年
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Solar, Lunar } = require('lunar-javascript');

// ---------- 基础表 ----------
const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const GAN_WX = ['木', '木', '火', '火', '土', '土', '金', '金', '水', '水'];
const ZHI_WX = ['水', '土', '木', '木', '土', '火', '火', '土', '金', '金', '土', '水'];
const SHENG = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' }; // A生B
const KE = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }; // A克B
const BEN_QI = { 子: '癸', 丑: '己', 寅: '甲', 卯: '乙', 辰: '戊', 巳: '丙', 午: '丁', 未: '己', 申: '庚', 酉: '辛', 戌: '戊', 亥: '壬' }; // 地支本气藏干

/** 天干对天干的十神(以日主为原点) */
export function ganShiShen(dayGan, otherGan) {
  const d = GAN.indexOf(dayGan);
  const o = GAN.indexOf(otherGan);
  if (d < 0 || o < 0) throw new Error(`未知天干: ${dayGan}/${otherGan}`);
  const dw = GAN_WX[d];
  const ow = GAN_WX[o];
  const same = d % 2 === o % 2; // 阴阳相同 → 偏
  if (dw === ow) return same ? '比肩' : '劫财';
  if (SHENG[dw] === ow) return same ? '食神' : '伤官';
  if (SHENG[ow] === dw) return same ? '偏印' : '正印';
  if (KE[dw] === ow) return same ? '偏财' : '正财';
  return same ? '七杀' : '正官';
}

/** 均时差(分钟)。简化公式,精度约 ±0.5 分钟,与精确值差不足以影响时柱判断(临界者请到网站核对)。 */
function equationOfTimeMinutes(y, m, d) {
  const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const doy = CUM[m - 1] + d + (leap && m > 2 ? 1 : 0);
  const B = (2 * Math.PI * (doy - 81)) / 364;
  return 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
}

const pad = n => String(n).padStart(2, '0');
const fmtYmd = s => `${s.getYear()}-${pad(s.getMonth())}-${pad(s.getDay())}`;
const fmtHms = s => `${pad(s.getHour())}:${pad(s.getMinute())}:${pad(s.getSecond())}`;

/**
 * 真太阳时修正:出生钟表时间(北京时间) + (经度-120)*4分钟 + 均时差
 * 用 UTC 做日期算术,避免宿主机时区影响。
 */
function applyTrueSolar(dt, longitude) {
  const utc = Date.UTC(dt.year, dt.month - 1, dt.day, dt.hour, dt.minute, dt.second);
  const eot = equationOfTimeMinutes(dt.year, dt.month, dt.day);
  const lonMin = (longitude - 120) * 4;
  const totalMin = lonMin + eot;
  const c = new Date(utc + Math.round(totalMin * 60000));
  const sign = totalMin >= 0 ? '+' : '-';
  const abs = Math.abs(totalMin);
  return {
    dt: {
      year: c.getUTCFullYear(), month: c.getUTCMonth() + 1, day: c.getUTCDate(),
      hour: c.getUTCHours(), minute: c.getUTCMinutes(), second: c.getUTCSeconds(),
    },
    eotMinutes: eot,
    lonMinutes: lonMin,
    offsetText: `${sign}${pad(Math.floor(abs / 60))}:${pad(Math.round(abs % 60))}`,
  };
}

function assertValidDate(y, m, d, h, mi) {
  const t = new Date(Date.UTC(y, m - 1, d, h, mi));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d
    || t.getUTCHours() !== h || t.getUTCMinutes() !== mi) {
    throw new Error(`出生日期不存在:${y}-${pad(m)}-${pad(d)} ${pad(h)}:${pad(mi)}`);
  }
}

/** 某干支在六十甲子中的序号(0-59) */
function jiaziIndex(gz) {
  const g = GAN.indexOf(gz[0]);
  const z = ZHI.indexOf(gz[1]);
  for (let i = 0; i < 60; i++) if (i % 10 === g && i % 12 === z) return i;
  return -1;
}

const WX_ORDER = ['木', '火', '土', '金', '水'];

/**
 * 主入口:八字排盘。
 * @param {object} a 参数(见 index.js 的 tool schema)
 * @returns {string} 供 LLM 直接阅读的排盘文本
 */
export function baziChart(a) {
  const minute = a.minute ?? 0;
  const calendar = a.calendar ?? 'solar';

  // 1) 归一为公历钟表时间(北京时间口径)
  let clock = { year: a.year, month: a.month, day: a.day, hour: a.hour, minute, second: 0 };
  let lunarBirth = null;
  if (calendar === 'lunar') {
    const m = a.is_leap_month ? -a.month : a.month;
    const lun = Lunar.fromYmdHms(a.year, m, a.day, a.hour, minute, 0);
    const sol = lun.getSolar();
    clock = { year: sol.getYear(), month: sol.getMonth(), day: sol.getDay(), hour: sol.getHour(), minute: sol.getMinute(), second: 0 };
    lunarBirth = lun;
  }
  assertValidDate(clock.year, clock.month, clock.day, clock.hour, clock.minute);

  // 2) 真太阳时(提供了出生地经度才校正,与占星网"选城市后自动校正"同思路)
  let eff = clock;
  let solarNote = '未校正(未提供出生地经度)';
  if (typeof a.longitude === 'number' && Number.isFinite(a.longitude)) {
    const r = applyTrueSolar(clock, a.longitude);
    eff = r.dt;
    solarNote = `已校正(经度${a.longitude}°,修正 ${r.offsetText},其中经度差 ${r.lonMinutes >= 0 ? '+' : ''}${r.lonMinutes.toFixed(0)} 分钟、均时差 ${r.eotMinutes >= 0 ? '+' : ''}${r.eotMinutes.toFixed(0)} 分钟)`;
  }

  // 3) 排盘
  const solar = Solar.fromYmdHms(eff.year, eff.month, eff.day, eff.hour, eff.minute, eff.second);
  const lunar = solar.getLunar();
  const ec = lunar.getEightChar();
  ec.setSect(a.late_zi_next_day ? 1 : 2); // 1=晚子时日柱算次日,2=算当天

  const p = (pref) => ({
    gz: ec[`get${pref}`](),
    gan: ec[`get${pref}`]()[0],
    zhi: ec[`get${pref}`]()[1],
    hide: ec[`get${pref}HideGan`](),
    shiShenGan: ec[`get${pref}ShiShenGan`](),
    shiShenZhi: ec[`get${pref}ShiShenZhi`](),
    naYin: ec[`get${pref}NaYin`](),
    xunKong: ec[`get${pref}XunKong`](),
  });
  const P = { year: p('Year'), month: p('Month'), day: p('Day'), time: p('Time') };
  const dayGan = P.day.gan;

  // 4) 五行统计(天干地支共 8 字;藏干另列)
  const wxCount = { 木: 0, 火: 0, 土: 0, 金: 0, 水: 0 };
  for (const k of ['year', 'month', 'day', 'time']) {
    wxCount[GAN_WX[GAN.indexOf(P[k].gan)]]++;
    wxCount[ZHI_WX[ZHI.indexOf(P[k].zhi)]]++;
  }
  const wxTotal = Object.values(wxCount).reduce((s, v) => s + v, 0);
  const wxLine = WX_ORDER.map(w => `${w}${wxCount[w]}`).join(' ');

  // 5) 大运
  const male = a.gender === 'male';
  const yun = ec.getYun(male ? 1 : 0);
  const daYunAll = yun.getDaYun();
  const daYun = daYunAll.filter(d => d.getGanZhi());
  const forward = daYun.length >= 1
    ? ((jiaziIndex(daYun[0].getGanZhi()) - jiaziIndex(P.month.gz) + 60) % 60) === 1
    : true;
  const dayunLine = daYun.map(d => `${d.getStartAge()}-${d.getEndAge()}岁 ${d.getGanZhi()}(${d.getStartYear()}-${d.getEndYear()})`).join(' | ');

  // 6) 指定流年(干支按立春分界;取年中日期查表)
  let liunian = null;
  if (a.target_year) {
    const ly = Lunar.fromYmdHms(a.target_year, 6, 1, 12, 0, 0);
    const gz = ly.getYearInGanZhiByLiChun();
    liunian = { year: a.target_year, gz, shiShen: ganShiShen(dayGan, gz[0]), zhiShiShen: ganShiShen(dayGan, BEN_QI[gz[1]]) };
  }

  // 7) 组装文本(LLM 直接阅读)
  const L = [];
  const genderText = male ? '乾造(男命)' : '坤造(女命)';
  L.push(`【八字排盘】${genderText}`);
  L.push(`公历:${fmtYmd(solar)} ${fmtHms(solar)}(钟表时间 ${pad(clock.hour)}:${pad(clock.minute)};真太阳时${solarNote})`);
  L.push(`农历:${lunar.toString().replace(/^农历/, '')}`);
  if (lunarBirth) L.push(`(按农历 ${a.year}年${a.is_leap_month ? '闰' : ''}${a.month}月${a.day}日 ${pad(a.hour)}时录入,已转公历)`);
  L.push('');
  L.push('四柱:');
  const rows = [
    ['      ', '年柱', '月柱', '日柱', '时柱'],
    ['干支  ', P.year.gz, P.month.gz, P.day.gz + '(日主)', P.time.gz],
    ['天干十神', P.year.shiShenGan, P.month.shiShenGan, '日主', P.time.shiShenGan],
    ['藏干  ', P.year.hide.join('·'), P.month.hide.join('·'), P.day.hide.join('·'), P.time.hide.join('·')],
    ['藏干十神', P.year.shiShenZhi.join('·'), P.month.shiShenZhi.join('·'), P.day.shiShenZhi.join('·'), P.time.shiShenZhi.join('·')],
    ['纳音  ', P.year.naYin, P.month.naYin, P.day.naYin, P.time.naYin],
    ['旬空  ', P.year.xunKong, P.month.xunKong, P.day.xunKong, P.time.xunKong],
  ];
  for (const r of rows) L.push(r.join('  '));
  L.push('');
  L.push(`日主:${dayGan}(${GAN_WX[GAN.indexOf(dayGan)]}${GAN.indexOf(dayGan) % 2 === 0 ? '·阳' : '·阴'})`);
  L.push(`五行(8字):${wxLine}(共${wxTotal}字;藏干另见四柱表)`);
  L.push(`胎元:${ec.getTaiYuan()} 命宫:${ec.getMingGong()} 身宫:${ec.getShenGong()}`);
  L.push('');
  L.push(`大运:${forward ? '顺排' : '逆排'};起运 ${yun.getStartYear()}年${yun.getStartMonth()}个月(自 ${fmtYmd(yun.getStartSolar())} 前后交入)`);
  L.push(`大运表:${dayunLine}`);
  if (liunian) {
    L.push(`${liunian.year} 流年:${liunian.gz}(干${liunian.shiShen}/支本气${liunian.zhiShiShen};干支按立春分界)`);
  }
  L.push('');
  L.push('在线可视化排盘(免费,含神煞/详解):https://www.12sign.top/pages/plante/bazi');
  L.push('口径:节气定月柱 · 真太阳时(经度差+均时差) · 晚子时可切换 · 阳男阴女顺排三天折一年 | 占星网 12sign.top');
  L.push('解读请让 AI 基于以上数据展开;命理内容仅供娱乐与文化研究参考。');
  return L.join('\n');
}
