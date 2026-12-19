#!/usr/bin/env node
/**
 * 一键扫描脚本 — 自动分批调用 scan-verify API，实时显示进度，输出汇总表格。
 *
 * 用法：
 *   node tools/scan/scan.js --api-key <key> --keyword openai --target-group 2
 *   node tools/scan/scan.js --api-key <key> --keyword openai --dry-run
 *   node tools/scan/scan.js --api-key <key> --keyword google --target-group 4 --source-group 1
 *   node tools/scan/scan.js --api-key <key> --keyword openai --target-group 2 \
 *     --config ./custom-patterns.json --api-url https://your-domain.workers.dev
 */

const fs = require('fs');
const path = require('path');

// ─── Proxy support (HTTPS_PROXY / ALL_PROXY) ─────────────────────────────
let fetchFn = globalThis.fetch;
try {
  const nodeFetch = require('node-fetch');
  const { SocksProxyAgent } = require('socks-proxy-agent');
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy
    || process.env.ALL_PROXY || process.env.all_proxy;
  if (proxyUrl) {
    const agent = new SocksProxyAgent(proxyUrl);
    fetchFn = (url, opts = {}) => nodeFetch(url, { ...opts, agent });
    console.log(`代理: ${proxyUrl}`);
  }
} catch {
  // no proxy support, use native fetch
}

// ─── Args ──────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      args[key] = val;
    }
  }
  return args;
}

function printUsage() {
  console.log(`
用法：
  node tools/scan/scan.js --api-key <key> --keyword <keyword> [选项]

必填参数：
  --api-key      外部 API Key
  --keyword      搜索关键词（如 openai、google、microsoft）

可选参数：
  --target-group   目标分组 ID（dry-run 模式可省略）
  --source-group   只扫描该分组（默认扫全部）
  --dry-run        预览模式，不实际移动账号
  --config         配置文件路径（默认 tools/scan/verify-patterns.json）
  --api-url        API 地址（默认 https://outlook-email.tempmail16.workers.dev）
  --batch-size     每批数量（默认 10，最大 15）
  --delay          账号间延迟毫秒（默认 2000，脚本侧无需等待，由 Worker 控制）

示例：
  node tools/scan/scan.js --api-key abc123 --keyword openai --target-group 2
  node tools/scan/scan.js --api-key abc123 --keyword openai --dry-run
`);
}

// ─── Config ────────────────────────────────────────────────────────────────

function loadConfig(configPath) {
  const resolved = path.resolve(configPath);
  if (!fs.existsSync(resolved)) {
    console.error(`配置文件不存在: ${resolved}`);
    console.error('跳过配置，使用 Worker 内置默认规则。');
    return null;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(resolved, 'utf8'));
    const patterns = (raw.patterns || []).map(p => p.re);
    console.log(`已加载 ${patterns.length} 条匹配规则（${new Set(raw.patterns.map(p => p.lang)).size} 个语种）`);
    return patterns;
  } catch (e) {
    console.error(`配置文件解析失败: ${e.message}`);
    return null;
  }
}

// ─── API call ──────────────────────────────────────────────────────────────

async function callScanVerify(baseUrl, apiKey, body) {
  const url = `${baseUrl}/api/external/scan-verify`;
  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(body),
  });

  const json = await res.json();
  if (!json.success) {
    throw new Error(json.error?.message || JSON.stringify(json));
  }
  return json.data;
}

// ─── Main ──────────────────────────────────────────────────────────────────

async function main() {
  const args = parseArgs(process.argv);

  if (!args['api-key'] || !args.keyword) {
    printUsage();
    process.exit(1);
  }

  const apiKey = args['api-key'];
  const keyword = args.keyword;
  const targetGroup = args['target-group'] ? parseInt(args['target-group'], 10) : undefined;
  const sourceGroup = args['source-group'] ? parseInt(args['source-group'], 10) : undefined;
  const dryRun = !!args['dry-run'];
  const configPath = args.config || path.join(__dirname, 'verify-patterns.json');
  const baseUrl = (args['api-url'] || 'https://outlook-email.tempmail16.workers.dev').replace(/\/$/, '');
  const batchSize = Math.min(parseInt(args['batch-size'] || '10', 10), 15);

  if (!dryRun && !targetGroup) {
    console.error('错误：必须指定 --target-group（或使用 --dry-run 预览）');
    process.exit(1);
  }

  // Load config patterns
  const patterns = loadConfig(configPath);

  // Build request body template
  const buildBody = (offset) => ({
    keyword,
    target_group_id: targetGroup,
    dry_run: dryRun,
    source_group_id: sourceGroup,
    offset,
    limit: batchSize,
    ...(patterns ? { patterns } : {}),
  });

  console.log('');
  console.log(`关键词: ${keyword}`);
  console.log(`目标分组: ${targetGroup || '(无)'}`);
  console.log(`源分组: ${sourceGroup || '全部'}`);
  console.log(`模式: ${dryRun ? '预览（dry-run）' : '执行移动'}`);
  console.log(`每批: ${batchSize} 个账号`);
  console.log(`API: ${baseUrl}`);
  console.log('');

  // Scan loop
  const allMatched = [];
  const allFailed = [];
  let offset = 0;
  let total = 0;
  let batchNum = 0;
  let totalScanned = 0;
  let totalMatched = 0;
  let totalMoved = 0;
  let totalFailed = 0;

  const startTime = Date.now();

  while (true) {
    batchNum++;
    let data;
    try {
      data = await callScanVerify(baseUrl, apiKey, buildBody(offset));
    } catch (e) {
      console.error(`[批次 ${batchNum}] 请求失败: ${e.message}`);
      break;
    }

    total = data.total;
    totalScanned += data.scanned;
    totalMatched += data.matched;
    totalMoved += data.moved;
    totalFailed += data.failed;

    // Collect results
    for (const item of data.items) {
      if (item.matched) {
        allMatched.push({
          email: item.email,
          subject: item.subject,
          receivedAt: item.receivedAt,
          moved: item.moved,
          error: item.error,
        });
      }
      if (item.error) {
        allFailed.push({ email: item.email, error: item.error });
      }
    }

    // Progress line
    const pct = Math.min(100, Math.round((totalScanned / total) * 100));
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    process.stdout.write(
      `\r\x1b[K[${batchNum}] 已扫描 ${totalScanned}/${total} (${pct}%) | ` +
      `匹配 ${totalMatched} | 移动 ${totalMoved} | 失败 ${totalFailed} | ${elapsed}s`
    );

    if (!data.has_more) break;
    offset = data.next_offset;
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('\n');

  // Summary
  console.log('═'.repeat(60));
  console.log(`扫描完成 — 共 ${total} 个账号，${elapsed} 秒`);
  console.log('═'.repeat(60));
  console.log(`  匹配: ${totalMatched}`);
  console.log(`  移动: ${totalMoved}`);
  console.log(`  未匹配: ${total - totalMatched - totalFailed}`);
  console.log(`  失败: ${totalFailed}`);
  console.log('═'.repeat(60));

  if (allMatched.length > 0) {
    console.log('\n匹配的账号：');
    console.log('─'.repeat(80));
    console.log(
      '邮箱'.padEnd(40) +
      '主题'.padEnd(30) +
      '状态'
    );
    console.log('─'.repeat(80));
    for (const m of allMatched) {
      const status = m.moved ? '✓ 已移动' : m.error || 'dry-run';
      console.log(
        m.email.padEnd(40) +
        (m.subject || '').slice(0, 28).padEnd(30) +
        status
      );
    }
    console.log('─'.repeat(80));
  }

  if (allFailed.length > 0) {
    console.log('\n失败的账号：');
    for (const f of allFailed) {
      console.log(`  ✗ ${f.email}: ${f.error}`);
    }
  }

  console.log('');
}

main().catch(e => {
  console.error('脚本异常:', e.message);
  process.exit(1);
});
