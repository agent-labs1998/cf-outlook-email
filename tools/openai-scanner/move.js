#!/usr/bin/env node
/**
 * 批量移动账户到 OpenAI 分组
 * 
 * 用法：
 *   node tools/openai-scanner/move.js --api-key <key> --file to-move.txt
 *   node tools/openai-scanner/move.js --api-key <key> --emails "a@outlook.com,b@outlook.com"
 *   node tools/openai-scanner/move.js --api-key <key> --file to-move.txt --dry-run
 */

const fs = require('fs');
const path = require('path');

// ─── Proxy support ──────────────────────────────────────────────────────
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
} catch {}

// ─── Args ──────────────────────────────────────────────────────────────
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
  node tools/openai-scanner/move.js --api-key <key> [选项]

必填参数：
  --api-key      外部 API Key

账户来源（二选一）：
  --file         账户列表文件（每行一个邮箱）
  --emails       逗号分隔的邮箱列表

可选参数：
  --dry-run      预览模式，不实际移动
  --api-url      API 地址
  --openai-group OpenAI 分组 ID（默认 2）

示例：
  node tools/openai-scanner/move.js --api-key abc123 --file to-move.txt
  node tools/openai-scanner/move.js --api-key abc123 --emails "a@outlook.com,b@outlook.com"
`);
}

// ─── Main ───────────────────────────────────────────────────────────────
async function main() {
  const args = parseArgs(process.argv);

  if (!args['api-key']) {
    printUsage();
    process.exit(1);
  }

  const apiKey = args['api-key'];
  const dryRun = !!args['dry-run'];
  const baseUrl = (args['api-url'] || 'https://outlook-email.tempmail16.workers.dev').replace(/\/$/, '');
  const openaiGroupId = parseInt(args['openai-group'] || '2', 10);

  // Get email list
  let emails = [];
  if (args.file) {
    const filePath = path.resolve(args.file);
    if (!fs.existsSync(filePath)) {
      console.error(`文件不存在: ${filePath}`);
      process.exit(1);
    }
    emails = fs.readFileSync(filePath, 'utf8')
      .split('\n')
      .map(line => line.trim())
      .filter(line => line && line.includes('@'));
  } else if (args.emails) {
    emails = args.emails.split(',').map(e => e.trim()).filter(e => e.includes('@'));
  } else {
    console.error('错误：必须指定 --file 或 --emails');
    printUsage();
    process.exit(1);
  }

  if (emails.length === 0) {
    console.log('没有账户需要移动');
    process.exit(0);
  }

  console.log('');
  console.log('=== 批量移动到 OpenAI 分组 ===');
  console.log(`账户数: ${emails.length}`);
  console.log(`目标分组: OpenAI (ID=${openaiGroupId})`);
  console.log(`模式: ${dryRun ? '预览' : '执行'}`);
  console.log('');

  if (dryRun) {
    console.log('预览模式，以下账户将被移动:');
    emails.forEach(e => console.log(`  ${e}`));
    console.log(`\n共 ${emails.length} 个账户`);
    process.exit(0);
  }

  // Execute move via database (using wrangler)
  // For API-based move, we'd need a new endpoint
  // For now, output SQL for manual execution
  console.log('生成 SQL 语句...');
  
  const inClause = emails.map(e => `'${e}'`).join(',');
  const sql = `UPDATE accounts SET group_id = ${openaiGroupId}, updated_at = CURRENT_TIMESTAMP WHERE email IN (${inClause})`;
  
  const sqlFile = path.join(__dirname, 'move.sql');
  fs.writeFileSync(sqlFile, sql, 'utf8');
  console.log(`SQL 已写入: ${sqlFile}`);
  console.log('\n执行命令:');
  console.log(`  npx wrangler d1 execute outlook-email-db --remote --command "$(cat ${sqlFile})"`);
  console.log('\n或使用脚本执行:');
  console.log(`  node tools/openai-scanner/execute-move.js --sql-file ${sqlFile}`);
}

main().catch(e => {
  console.error('脚本异常:', e.message);
  process.exit(1);
});
