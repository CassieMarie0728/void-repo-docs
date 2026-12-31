import { test } from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { fetchRepoInfo, selectEvidencePaths } from './repository.ts';

test('a repo snapshot reads actual deployment/schema/auth evidence, with timeouts and redacted env examples', async () => {
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: { dev: 'vite build && wrangler dev', 'db:local': 'wrangler d1 migrations apply DB --local' }, dependencies: { mysql2: 'legacy' }, packageManager: 'pnpm@10.4.1' }),
    'README.md': '# Example project',
    'wrangler.jsonc': '{"main":"server/worker.ts","d1_databases":[{"binding":"DB"}]}',
    'drizzle.config.ts': 'export default defineConfig({\n dialect: "sqlite",\n schema: "./drizzle/schema.ts"\n});',
    'server/worker.ts': 'export default { fetch(request, env) { return env.DB.prepare("SELECT 1"); } };',
    'drizzle/schema.ts': 'import { sqliteTable } from "drizzle-orm/sqlite-core";',
    'server/_core/oauth.ts': 'const authUrl = "https://github.com/login/oauth/authorize";',
    '.env.example': 'JWT_SECRET=do-not-send-this-value\n export API_TOKEN=exported-private-token\n  INDENTED_SECRET=indented-private-token\nPRIVATE_KEY="first-secret-line\nSENSITIVEBASE64=\nlast-secret-line"\nPUBLIC_URL=https://example.test',
  };
  const paths = Object.keys(files);
  const calls: string[] = [];
  const get = (async (url: string, options: any) => {
    calls.push(url);
    assert.equal(options.timeout, 15000);
    assert.equal(options.maxRedirects, 0);
    if (url.endsWith('/commits/main')) return { data: { sha: 'commit-snapshot', commit: { tree: { sha: 'tree-snapshot' } } } };
    if (url.includes('/git/trees/')) return { data: { tree: paths.map((path, index) => ({ path, type: 'blob', sha: `blob-${index}`, size: files[path].length })) } };
    if (url.includes('/git/blobs/')) {
      const index = Number(url.split('blob-')[1]);
      return { data: { encoding: 'base64', content: Buffer.from(files[paths[index]]).toString('base64') } };
    }
    return { data: { full_name: 'example/project', default_branch: 'main', language: 'TypeScript' } };
  }) as any;
  const context = await fetchRepoInfo('example', 'project', { get });
  assert.equal(context.revision, 'commit-snapshot');
  assert.ok(context.sources.find(source => source.path === 'wrangler.jsonc')?.content.includes('d1_databases'));
  assert.ok(context.sources.find(source => source.path === 'drizzle.config.ts')?.content.includes('sqlite'));
  assert.ok(context.sources.find(source => source.path.endsWith('oauth.ts'))?.content.includes('github.com/login'));
  assert.equal(context.packageJson?.dependencies.mysql2, 'legacy');
  assert.ok(!JSON.stringify(context.sources).includes('do-not-send-this-value'));
  const environment = context.sources.find(source => source.path === '.env.example')!.content;
  assert.match(environment, /API_TOKEN=\[configure privately\]/);
  assert.match(environment, /INDENTED_SECRET=\[configure privately\]/);
  assert.match(environment, /PRIVATE_KEY=\[configure privately\]/);
  assert.ok(!environment.includes('exported-private-token'));
  assert.ok(!environment.includes('indented-private-token'));
  assert.ok(!environment.includes('secret-line'));
  assert.ok(!environment.includes('SENSITIVEBASE64'));
  assert.ok(calls.every(url => url.startsWith('https://api.github.com/repos/example/project')));
  assert.ok(context.sources.reduce((size, source) => size + source.content.length, 0) <= 36000);
});

test('only bounded relevant files are selected; real secret files and dependency trees are excluded', () => {
  const result = selectEvidencePaths(['package.json', 'README.md', 'wrangler.toml', 'drizzle.config.ts', 'server/worker.ts', '.env', '.env.production', 'secret.pem', 'node_modules/secret.ts', '.env.example']);
  assert.ok(result.includes('wrangler.toml'));
  assert.ok(result.includes('drizzle.config.ts'));
  assert.ok(result.includes('.env.example'));
  assert.ok(!result.includes('.env'));
  assert.ok(!result.includes('secret.pem'));
  assert.ok(!result.some(path => path.startsWith('node_modules/')));
  assert.ok(result.length <= 12);
});

test('partial inventories and unreadable files are marked unknown rather than invented', async () => {
  const get = (async (url: string) => {
    if (url.includes('/commits/')) return { data: { sha: 'snapshot', commit: { tree: { sha: 'tree' } } } };
    if (url.includes('/git/trees/')) return { data: { truncated: true, tree: [{ type: 'blob', path: 'package.json', sha: 'broken', size: 100 }] } };
    if (url.includes('/git/blobs/')) throw new Error('unavailable');
    return { data: { full_name: 'example/project', default_branch: 'main' } };
  }) as any;
  const context = await fetchRepoInfo('example', 'project', { get });
  assert.equal(context.packageJson, undefined);
  assert.deepEqual(context.sources, []);
  assert.match(context.evidenceNotes.join(' '), /partial file inventory/);
  assert.match(context.evidenceNotes.join(' '), /could not be read/);
});

test('badge-only React projects include product implementation instead of only metadata', () => {
  const paths = ['package.json', 'README.md', '.env.example', 'src/App.tsx', 'src/main.tsx', 'src/components/AndroidHub.tsx', 'node_modules/pkg/components/Secret.tsx', 'dist/components/Bundle.tsx'];
  const selected = selectEvidencePaths(paths);
  assert.ok(selected.includes('src/App.tsx'));
  assert.ok(selected.includes('src/components/AndroidHub.tsx'));
  assert.ok(!selected.some(path => /node_modules|dist\//.test(path)));
});

test('full-stack evidence keeps runtime, dialect, auth and database alongside UI', () => {
  const paths = ['package.json', 'README.md', 'client/src/App.tsx', 'client/src/pages/Dashboard.tsx', 'client/src/components/FrontMatterEditor.tsx', 'wrangler.jsonc', 'drizzle.config.ts', 'server/worker.ts', 'drizzle/schema.ts', 'server/_core/oauth.ts', 'server/db.ts', 'server/routers.ts'];
  const selected = selectEvidencePaths([...paths, 'client/src/components/DashboardLayout.tsx', 'client/src/components/DashboardLayoutSkeleton.tsx']);
  for (const path of paths) assert.ok(selected.includes(path), path);
  assert.equal(selected.length, 12);
});

test('large early files cannot consume the entire source budget', async () => {
  const files: Record<string, string> = { 'package.json': JSON.stringify({ scripts: { dev: 'vite' }, description: 'x'.repeat(14000) }), 'src/App.tsx': 'x'.repeat(14000), 'src/components/Editor.tsx': 'x'.repeat(14000), 'src/pages/Dashboard.tsx': 'x'.repeat(14000), 'README.md': 'x'.repeat(14000), 'wrangler.jsonc': 'x'.repeat(14000), 'drizzle.config.ts': 'x'.repeat(14000), 'server/worker.ts': 'x'.repeat(14000), 'drizzle/schema.ts': 'x'.repeat(14000), 'server/_core/oauth.ts': 'x'.repeat(14000), 'server/db.ts': 'actual database evidence', 'server/routers.ts': 'actual route evidence' };
  const paths = Object.keys(files);
  const get = (async (url: string) => {
    if (url.includes('/commits/')) return { data: { sha: 'snapshot', commit: { tree: { sha: 'tree' } } } };
    if (url.includes('/git/trees/')) return { data: { tree: paths.map((path, i) => ({ type: 'blob', path, sha: String(i), size: files[path].length })) } };
    if (url.includes('/git/blobs/')) return { data: { encoding: 'base64', content: Buffer.from(files[paths[Number(url.split('/').at(-1))]]).toString('base64') } };
    return { data: { full_name: 'example/project', default_branch: 'main' } };
  }) as any;
  const context = await fetchRepoInfo('example', 'project', { get });
  assert.equal(context.sources.length, 12);
  assert.ok(context.sources.every(source => source.content.length > 0));
  assert.ok(context.sources.reduce((size, source) => size + source.content.length, 0) <= 36000);
  assert.equal(context.sources.find(source => source.path === 'server/db.ts')?.content, 'actual database evidence');
});

test('authenticated GitHub reads never consume or populate the shared anonymous cache', async () => {
  const originalGet = axios.get;
  const previousToken = process.env.GITHUB_TOKEN;
  delete process.env.GITHUB_TOKEN;
  let calls = 0;
  try {
    axios.get = (async (url: string, options: any) => {
      calls++;
      if (url.includes('/commits/')) return { data: { sha: 'snapshot', commit: { tree: { sha: 'tree' } } } };
      if (url.includes('/git/trees/')) return { data: { tree: [] } };
      const credential = options.headers.Authorization;
      return { data: { full_name: 'cache-test/project', default_branch: 'main', description: credential === 'Bearer fixture-a' ? 'private-a' : credential === 'Bearer fixture-b' ? 'private-b' : 'public' } };
    }) as typeof axios.get;
    const a = await fetchRepoInfo('cache-test', 'project', { token: 'fixture-a' });
    const anonymous = await fetchRepoInfo('cache-test', 'project');
    const b = await fetchRepoInfo('cache-test', 'project', { token: 'fixture-b' });
    assert.equal(a.description, 'private-a');
    assert.equal(anonymous.description, 'public');
    assert.equal(b.description, 'private-b');
    const before = calls;
    assert.equal((await fetchRepoInfo('cache-test', 'project')).description, 'public');
    assert.equal(calls, before);
  } finally {
    axios.get = originalGet;
    if (previousToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = previousToken;
  }
});
