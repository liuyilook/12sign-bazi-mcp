/**
 * 通过 GitHub Git Data API 推送全部文件(绕开被阻断的 github.com:443 git 通道)。
 * 仅依赖 api.github.com 连通性。用法:在仓库目录内 node push-via-api.mjs
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const token = execSync('gh auth token').toString().trim();
const repo = 'liuyilook/12sign-bazi-mcp';

const api = async (path, opts = {}) => {
  const r = await fetch(`https://api.github.com${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': '12sign-push-script',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path} -> ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
};

const files = execSync('git ls-files').toString().trim().split('\n').filter(Boolean);
console.log(`files: ${files.length}`);

// 空仓库需先播种一个初始 commit(Contents API 允许在空仓库创建文件)
let headSha = null;
try {
  const ref = await api(`/repos/${repo}/git/ref/heads%2Fmain`);
  headSha = ref.object.sha;
} catch {
  const readme = fs.readFileSync('README.md').toString('base64');
  await api(`/repos/${repo}/contents/README.md`, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'init: seed README',
      content: readme,
    }),
  });
  const ref = await api(`/repos/${repo}/git/ref/heads%2Fmain`);
  headSha = ref.object.sha;
  console.log(`seeded initial commit: ${headSha.slice(0, 7)}`);
}

const tree = [];
for (const f of files) {
  const content = fs.readFileSync(f).toString('base64');
  const blob = await api(`/repos/${repo}/git/blobs`, {
    method: 'POST',
    body: JSON.stringify({ content, encoding: 'base64' }),
  });
  tree.push({ path: f, mode: '100644', type: 'blob', sha: blob.sha });
  console.log(`blob ok: ${f}`);
}

const t = await api(`/repos/${repo}/git/trees`, {
  method: 'POST',
  body: JSON.stringify({ tree }),
});

const c = await api(`/repos/${repo}/git/commits`, {
  method: 'POST',
  body: JSON.stringify({
    message: '12sign-bazi-mcp v1.0.0: Claude 八字排盘 MCP(四柱·十神·大运流年,节气定月柱·真太阳时·本地计算)',
    tree: t.sha,
    parents: headSha ? [headSha] : [],
  }),
});

await api(`/repos/${repo}/git/refs/heads/main`, {
  method: 'PATCH',
  body: JSON.stringify({ sha: c.sha, force: true }),
});

console.log(`DONE commit=${c.sha} files=${tree.length}`);
