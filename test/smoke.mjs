/**
 * 冒烟测试:以 stdio + NDJSON JSON-RPC 方式拉起 MCP 服务器,
 * 走完 initialize → tools/list → tools/call 全流程,并做关键断言。
 * 用法:node test/smoke.mjs
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const child = spawn(process.execPath, [path.join(ROOT, 'index.js')], {
  stdio: ['pipe', 'pipe', 'inherit'],
});

let buf = '';
const pending = new Map();
let nextId = 1;

child.stdout.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch { /* 非 JSON 行忽略 */ }
  }
});

function rpc(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`超时:${method}`)); } }, 15000);
  });
}
function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
}

const assert = (cond, msg) => {
  if (!cond) { console.error(`✗ FAIL: ${msg}`); process.exitCode = 1; }
  else console.log(`✓ ${msg}`);
};

// ---------- 1. initialize ----------
const init = await rpc('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'smoke', version: '0.0.1' },
});
assert(init.result && init.result.serverInfo.name === '12sign-bazi-mcp', `initialize 成功 (server: ${init.result?.serverInfo?.name} v${init.result?.serverInfo?.version})`);
notify('notifications/initialized');

// ---------- 2. tools/list ----------
const list = await rpc('tools/list', {});
const names = (list.result.tools || []).map(t => t.name);
assert(names.includes('bazi_chart'), `tools/list 含 bazi_chart: ${names.join(',')}`);

// ---------- 3. 基础排盘(北京,真太阳时) ----------
const r1 = await rpc('tools/call', {
  name: 'bazi_chart',
  arguments: { year: 1990, month: 6, day: 15, hour: 10, minute: 30, gender: 'male', longitude: 116.4, target_year: 2026 },
});
const t1 = r1.result.content[0].text;
console.log('\n----- 用例1:1990-06-15 10:30 北京男命 -----\n' + t1 + '\n');
assert(r1.result.isError !== true, '用例1 正常返回');
assert(t1.includes('乾造'), '用例1 乾造(男命)');
assert(t1.includes('庚午'), '用例1 年柱庚午(1990 庚午年)');
assert(t1.includes('已校正'), '用例1 真太阳时已校正');
assert(t1.includes('2026 流年'), '用例1 含 2026 流年');

// ---------- 4. 晚子时开关对照(23:30 出生) ----------
const r2a = await rpc('tools/call', {
  name: 'bazi_chart',
  arguments: { year: 1990, month: 6, day: 15, hour: 23, minute: 30, gender: 'female' },
});
const r2b = await rpc('tools/call', {
  name: 'bazi_chart',
  arguments: { year: 1990, month: 6, day: 15, hour: 23, minute: 30, gender: 'female', late_zi_next_day: true },
});
const d2a = (r2a.result.content[0].text.match(/日主\s*([甲-癸])/) || [])[1];
const d2b = (r2b.result.content[0].text.match(/日主\s*([甲-癸])/) || [])[1];
assert(r2a.result.content[0].text !== r2b.result.content[0].text, '用例2 晚子时开关改变排盘结果');
assert(r2b.result.content[0].text.includes('坤造'), '用例2 坤造(女命)');

// ---------- 5. 农历输入 + 西部经度校正 ----------
const r3 = await rpc('tools/call', {
  name: 'bazi_chart',
  arguments: { year: 1985, month: 8, day: 20, hour: 6, gender: 'female', calendar: 'lunar', longitude: 87.6 },
});
const t3 = r3.result.content[0].text;
console.log('----- 用例3:农历1985-08-20 卯时 乌鲁木齐 -----\n' + t3.split('\n').slice(0, 4).join('\n') + '\n...');
assert(r3.result.isError !== true, '用例3 农历输入正常返回');
assert(t3.includes('-'), '用例3 已转公历');

// ---------- 6. 非法日期报错 ----------
const r4 = await rpc('tools/call', {
  name: 'bazi_chart',
  arguments: { year: 1990, month: 2, day: 30, hour: 10, gender: 'male' },
});
assert(r4.result.isError === true, `用例4 非法日期返回 isError(${r4.result.content[0].text.slice(0, 30)}...)`);

// ---------- 7. 十神一致性:库结果 vs 自实现 ganShiShen ----------
const { ganShiShen } = await import('../lib/bazi.js');
const mSS = t1.match(/天干十神\s+(\S+)\s+(\S+)\s+日主\s+(\S+)/);
const mGZ = t1.match(/干支\s+(\S+)\s+(\S+)\s+(\S+)\(日主\)\s+(\S+)/);
const mDay = t1.match(/日主:\s*([甲乙丙丁戊己庚辛壬癸])/);
if (mSS && mGZ && mDay) {
  const dayGan = mDay[1];
  const mine = [mGZ[1][0], mGZ[2][0], mGZ[4][0]].map(g => ganShiShen(dayGan, g));
  assert(JSON.stringify(mine) === JSON.stringify([mSS[1], mSS[2], mSS[3]]),
    `用例7 十神自实现与历法库一致:年${mine[0]} 月${mine[1]} 时${mine[2]}(库:${mSS[1]}/${mSS[2]}/${mSS[3]})`);
} else {
  assert(false, '用例7 解析排盘文本失败');
}

child.kill();
console.log(process.exitCode ? '\n== 冒烟测试存在失败项 ==' : '\n== 冒烟测试全部通过 ==');
process.exit(process.exitCode || 0);
