#!/usr/bin/env node
/**
 * 执行 SQL 移动语句
 * 
 * 用法：
 *   node tools/openai-scanner/execute-move.js --sql-file move.sql
 *   node tools/openai-scanner/execute-move.js --sql "UPDATE accounts SET group_id=2 WHERE email IN (...)"
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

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

// ─── Main ───────────────────────────────────────────────────────────────
function main() {
  const args = parseArgs(process.argv);

  let sql = '';
  if (args['sql-file']) {
    const filePath = path.resolve(args['sql-file']);
    if (!fs.existsSync(filePath)) {
      console.error(`文件不存在: ${filePath}`);
      process.exit(1);
    }
    sql = fs.readFileSync(filePath, 'utf8').trim();
  } else if (args.sql) {
    sql = args.sql.trim();
  } else {
    console.error('错误：必须指定 --sql-file 或 --sql');
    process.exit(1);
  }

  if (!sql) {
    console.error('SQL 语句为空');
    process.exit(1);
  }

  console.log('执行 SQL:');
  console.log(sql.substring(0, 200) + (sql.length > 200 ? '...' : ''));
  console.log('');

  // Load env vars from .dev.vars
  const devVarsPath = path.resolve('A:/cloudflare/.dev.vars');
  if (!fs.existsSync(devVarsPath)) {
    console.error('.dev.vars 不存在');
    process.exit(1);
  }

  const envVars = {};
  fs.readFileSync(devVarsPath, 'utf8').split('\n').forEach(line => {
    const match = line.match(/^([^=]+)=(.*)$/);
    if (match) {
      envVars[match[1].trim()] = match[2].trim();
    }
  });

  // Execute wrangler command
  const cmd = `npx wrangler d1 execute outlook-email-db --remote --command "${sql.replace(/"/g, '\\"')}"`;
  
  try {
    console.log('执行中...');
    const result = execSync(cmd, {
      cwd: path.resolve('A:/cloudflare/cf-outlook-email'),
      env: { ...process.env, ...envVars },
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    
    console.log(result);
    
    // Parse changes count
    const changesMatch = result.match(/"changes":\s*(\d+)/);
    if (changesMatch) {
      console.log(`\n✓ 成功移动 ${changesMatch[1]} 个账户`);
    }
  } catch (e) {
    console.error('执行失败:', e.message);
    if (e.stderr) {
      console.error(e.stderr);
    }
    process.exit(1);
  }
}

main();
