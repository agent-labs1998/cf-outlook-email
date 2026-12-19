import { Hono } from 'hono';
import type { Env, AccountRow, GraphMailMessage } from '../types';
import { query, first, run } from '../db';
import { ok, fail } from '../response';
import { getAccessToken, fetchEmails } from '../graph';

// External API: fetch emails by API key, no login required.
// Mounted BEFORE the cookie auth middleware so it is not gated by sessions.
const external = new Hono<{ Bindings: Env }>();

// API-key auth: accept `X-API-Key` header or `?key=` query param
external.use('*', async (c, next) => {
  const row = await first<{ value: string }>(
    c.env.DB,
    "SELECT value FROM settings WHERE key = 'external_api_key'",
    []
  );
  const configured = row?.value;
  if (!configured) {
    return fail('API_DISABLED', '对外 API 未启用：请在「系统设置」生成 API Key', 403);
  }
  const provided = c.req.header('X-API-Key') || c.req.query('key') || '';
  if (provided !== configured) {
    return fail('UNAUTHORIZED', 'API Key 无效', 401);
  }
  await next();
});

// GET /api/external/emails?email=<addr>&folder=inbox|junkemail|deleteditems|all&top=10&keyword=&includeBody=1
external.get('/emails', async (c) => {
  const email = (c.req.query('email') || '').trim().toLowerCase();
  if (!email) return fail('BAD_REQUEST', '缺少 email 参数', 400);

  const folder = c.req.query('folder') || 'inbox';
  const top = Math.min(parseInt(c.req.query('top') || '10', 10) || 10, 50);
  const keyword = c.req.query('keyword') || undefined;
  // bodyPreview is truncated to 255 chars by Graph; includeBody=1 adds the full plain-text body
  const includeBody = ['1', 'true'].includes((c.req.query('includeBody') || '').toLowerCase());

  const acc = await first<AccountRow>(
    c.env.DB,
    'SELECT * FROM accounts WHERE lower(email) = ?',
    [email]
  );
  if (!acc) return fail('NOT_FOUND', '账号不存在', 404);
  if (acc.status === 'disabled') return fail('DISABLED', '该账号已停用', 400);

  const tok = await getAccessToken(acc.client_id, acc.refresh_token);
  if (!tok.token) {
    await run(c.env.DB, "UPDATE accounts SET status = 'error', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [acc.id]);
    return fail('TOKEN_FAILED', tok.error?.message || 'Token 获取失败', 502);
  }
  // Persist a rotated refresh_token if Microsoft issued one
  if (tok.newRefreshToken && tok.newRefreshToken !== acc.refresh_token) {
    await run(
      c.env.DB,
      "UPDATE accounts SET refresh_token = ?, status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [tok.newRefreshToken, acc.id]
    );
  } else if (acc.status === 'error') {
    // Token works without rotation: clear the stale error flag
    await run(c.env.DB, "UPDATE accounts SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?", [acc.id]);
  }

  const result = await fetchEmails(tok.token, { folder, top, skip: 0, keyword, includeBody });
  if (result.error) return fail('GRAPH_ERROR', result.error.message, 502);

  const items = (result.items ?? []).map((e) => ({
    id: e.id,
    subject: e.subject ?? '(无主题)',
    from: {
      name: e.from?.emailAddress?.name ?? '',
      address: e.from?.emailAddress?.address ?? '',
    },
    receivedDateTime: e.receivedDateTime,
    bodyPreview: e.bodyPreview ?? '',
    ...(includeBody ? { body: e.body?.content ?? '' } : {}),
    isRead: e.isRead,
  }));

  return ok({ email, folder, count: items.length, items });
});

// GET /api/external/accounts - list mailboxes known to the system (D1 only, no Graph calls).
// Lets callers discover email addresses before calling /emails.
external.get('/accounts', async (c) => {
  const groupId = c.req.query('group_id');
  const keyword = (c.req.query('keyword') || '').trim();
  const status = (c.req.query('status') || '').trim();
  const limit = Math.min(parseInt(c.req.query('limit') || '50', 10) || 50, 200);
  const offset = Math.max(parseInt(c.req.query('offset') || '0', 10) || 0, 0);

  let sql = `SELECT a.email, a.status, a.remark, a.group_id, a.created_at, g.name AS group_name
             FROM accounts a LEFT JOIN groups g ON a.group_id = g.id`;
  const where: string[] = [];
  const condParams: unknown[] = [];
  if (groupId) { where.push('group_id = ?'); condParams.push(parseInt(groupId, 10)); }
  if (status) { where.push('status = ?'); condParams.push(status); }
  if (keyword) { where.push('email LIKE ?'); condParams.push(`%${keyword}%`); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';

  const rows = await query<{ email: string; status: string; remark: string; group_id: number; created_at: string; group_name: string | null }>(
    c.env.DB, sql, [...condParams, limit, offset]
  );

  let countSql = 'SELECT COUNT(*) AS n FROM accounts';
  if (where.length) countSql += ' WHERE ' + where.join(' AND ');
  const countRow = await first<{ n: number }>(c.env.DB, countSql, condParams);
  const total = countRow?.n ?? 0;

  return ok({
    total,
    offset,
    limit,
    has_more: offset + rows.length < total,
    items: rows,
  });
});

// GET /api/external/groups - list mailbox groups with account counts (D1 only, no Graph calls).
// Agents pick a group id here, then filter /accounts with group_id.
external.get('/groups', async (c) => {
  const rows = await query<{ id: number; name: string; description: string; color: string; account_count: number }>(
    c.env.DB,
    `SELECT g.id, g.name, g.description, g.color,
            (SELECT COUNT(*) FROM accounts a WHERE a.group_id = g.id) AS account_count
     FROM groups g ORDER BY g.id`
  );
  return ok({ total: rows.length, items: rows });
});

// Default verification patterns (used when no custom patterns are provided)
const DEFAULT_VERIFICATION_PATTERNS: { lang: string; re: string }[] = [
  { lang: 'en', re: 'verif(y|ication)\\s*code' },
  { lang: 'en', re: 'verify your (email|account)' },
  { lang: 'en', re: 'confirm your (email|account)' },
  { lang: 'en', re: 'temporary.*code' },
  { lang: 'en', re: 'security code' },
  { lang: 'zh', re: '验证码' },
  { lang: 'de', re: 'bestätigungscode|verifizierungscode' },
  { lang: 'fr', re: 'code de v[ée]rification|code de confirmation|code.*temporaire' },
  { lang: 'es', re: 'c[óo]digo de verificaci[óo]n|c[óo]digo de confirmaci[óo]n' },
  { lang: 'it', re: 'codice di verifica|codice di conferm|codice.*temporaneo' },
  { lang: 'pt', re: 'c[óo]digo de verifica[çc][ãa]o|c[óo]digo de confirma[çc][ãa]o' },
  { lang: 'ru', re: 'код подтвержден|подтвердите' },
  { lang: 'ja', re: '認証コード|確認コード' },
  { lang: 'ko', re: '인증 코드|확인 코드' },
  { lang: 'ar', re: 'رمز التحقق|كود التأكيد' },
  { lang: 'tr', re: 'doğrulama kodu|onay kodu' },
];
// Fallback: body contains 6-digit code + subject contains any "verify/confirm" root
const FALLBACK_BODY_RE = /\b\d{6}\b/;
const FALLBACK_SUBJECT_RE = /verif|veri[cf]|confirm|codice|código|code|bestätig|確認|验证|인증|تأكيد|doğrula/i;

// Check if an email indicates the account has registered/bound the target service
function isVerificationEmail(subject: string, bodyPreview: string, customPatterns?: string[]): boolean {
  const text = (subject + ' ' + bodyPreview).toLowerCase();
  const patterns = customPatterns && customPatterns.length > 0
    ? customPatterns.map(re => new RegExp(re, 'i'))
    : DEFAULT_VERIFICATION_PATTERNS.map(p => new RegExp(p.re, 'i'));

  for (const re of patterns) {
    if (re.test(text)) return true;
  }
  // Fallback: 6-digit code + verification keyword root anywhere
  if (FALLBACK_BODY_RE.test(bodyPreview) && FALLBACK_SUBJECT_RE.test(text)) return true;
  return false;
}

// Anti-throttle safety
const ACCOUNT_DELAY_MS = 2000; // 2s between each account to avoid Microsoft rate limits

const SEARCH_DEFAULT_FOLDERS = ['inbox', 'junkemail', 'deleteditems'] as const;
const SEARCH_ALLOWED_FOLDERS = new Set<string>(SEARCH_DEFAULT_FOLDERS);
type SearchMode = 'any' | 'from' | 'subject' | 'body';

interface SearchMailMatch {
  folder: string;
  id: string;
  subject: string;
  from: { name: string; address: string };
  receivedDateTime: string;
  bodyPreview: string;
  isRead: boolean;
  hasAttachments: boolean;
}

interface SearchAccountResult {
  email: string;
  matched: boolean;
  matches: SearchMailMatch[];
  error?: string;
}

function normalizeSearchMode(mode: unknown): SearchMode {
  return mode === 'from' || mode === 'subject' || mode === 'body' || mode === 'any' ? mode : 'any';
}

function normalizeSearchFolders(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : SEARCH_DEFAULT_FOLDERS;
  const folders = raw
    .map((f) => String(f).trim().toLowerCase())
    .filter((f) => SEARCH_ALLOWED_FOLDERS.has(f));
  return [...new Set(folders)].slice(0, SEARCH_DEFAULT_FOLDERS.length);
}

function matchesMail(message: GraphMailMessage, query: string, mode: SearchMode): boolean {
  const q = query.toLowerCase();
  const fromText = [
    message.from?.emailAddress?.name ?? '',
    message.from?.emailAddress?.address ?? '',
  ].join(' ').toLowerCase();
  const subjectText = (message.subject ?? '').toLowerCase();
  const bodyText = (message.bodyPreview ?? '').toLowerCase();
  if (mode === 'from') return fromText.includes(q);
  if (mode === 'subject') return subjectText.includes(q);
  if (mode === 'body') return [subjectText, bodyText].join(' ').includes(q);
  const text = [fromText, subjectText, bodyText].join(' ');
  return text.includes(q);
}

function formatMailMatch(folder: string, message: GraphMailMessage): SearchMailMatch {
  return {
    folder,
    id: message.id,
    subject: message.subject ?? '(无主题)',
    from: {
      name: message.from?.emailAddress?.name ?? '',
      address: message.from?.emailAddress?.address ?? '',
    },
    receivedDateTime: message.receivedDateTime,
    bodyPreview: message.bodyPreview ?? '',
    isRead: message.isRead,
    hasAttachments: message.hasAttachments,
  };
}

// Sleep helper
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function searchAccountMails(
  db: D1Database,
  acc: AccountRow,
  opts: { query: string; mode: SearchMode; folders: string[]; topPerFolder: number; pagesPerFolder: number }
): Promise<SearchAccountResult> {
  const row: SearchAccountResult = { email: acc.email, matched: false, matches: [] };

  const tok = await getAccessToken(acc.client_id, acc.refresh_token);
  if (!tok.token) {
    row.error = tok.error?.message || 'Token 获取失败';
    return row;
  }

  if (tok.newRefreshToken && tok.newRefreshToken !== acc.refresh_token) {
    await run(
      db,
      "UPDATE accounts SET refresh_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [tok.newRefreshToken, acc.id]
    );
  }

  for (const folder of opts.folders) {
    for (let page = 0; page < opts.pagesPerFolder; page++) {
      const result = await fetchEmails(tok.token, {
        folder,
        top: opts.topPerFolder,
        skip: page * opts.topPerFolder,
      });

      if (result.error) {
        row.error = result.error.code === 'RATE_LIMITED' ? '429 限流，已跳过' : result.error.message;
        return row;
      }

      const pageItems = result.items ?? [];
      for (const item of pageItems) {
        if (matchesMail(item, opts.query, opts.mode)) {
          row.matches.push(formatMailMatch(folder, item));
        }
      }

      if (pageItems.length < opts.topPerFolder) break;
    }
  }

  row.matches.sort((a, b) => (b.receivedDateTime ?? '').localeCompare(a.receivedDateTime ?? ''));
  row.matched = row.matches.length > 0;
  return row;
}

// Process a single account: fetch emails, check for verification, optionally move group
// NEVER marks accounts as error — transient failures should not corrupt account status
async function scanAccount(
  db: D1Database,
  acc: AccountRow,
  keyword: string,
  targetGroupId: number,
  dryRun: boolean,
  customPatterns?: string[]
): Promise<{ email: string; matched: boolean; subject?: string; receivedAt?: string; moved: boolean; error?: string }> {
  const row = { email: acc.email, matched: false, moved: false } as {
    email: string; matched: boolean; subject?: string; receivedAt?: string; moved: boolean; error?: string;
  };

  // Get access token (don't mark account as error — failures may be transient)
  const tok = await getAccessToken(acc.client_id, acc.refresh_token);
  if (!tok.token) {
    row.error = tok.error?.message || 'Token 获取失败';
    return row;
  }
  // Persist rotated refresh_token
  if (tok.newRefreshToken && tok.newRefreshToken !== acc.refresh_token) {
    await run(
      db,
      "UPDATE accounts SET refresh_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [tok.newRefreshToken, acc.id]
    );
  }

  // Fetch recent emails from inbox + junk (no Graph $search — filter locally to avoid 400 errors)
  const result = await fetchEmails(tok.token, { folder: 'all', top: 10, skip: 0 });
  if (result.error) {
    // On rate limit (429), surface it so the caller can back off
    row.error = result.error.code === 'RATE_LIMITED' ? '429 限流，已跳过' : result.error.message;
    return row;
  }

  // Local filter: match keyword in subject/from/bodyPreview, then check for verification
  const kw = keyword.toLowerCase();
  for (const e of result.items ?? []) {
    const subject = e.subject ?? '';
    const body = e.bodyPreview ?? '';
    const fromAddr = e.from?.emailAddress?.address ?? '';
    const text = (subject + ' ' + body + ' ' + fromAddr).toLowerCase();
    // Must match the service keyword AND contain verification indicators
    if (text.includes(kw) && isVerificationEmail(subject, body, customPatterns)) {
      row.matched = true;
      row.subject = subject;
      row.receivedAt = e.receivedDateTime;
      break;
    }
  }

  // Move to target group if matched and not dry run
  if (row.matched && !dryRun) {
    try {
      await run(
        db,
        'UPDATE accounts SET group_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [targetGroupId, acc.id]
      );
      row.moved = true;
    } catch {
      row.error = '移动分组失败';
    }
  }

  return row;
}

// POST /api/external/scan-verify - batch scan accounts for service registration
// Body: { keyword, target_group_id?, dry_run?, source_group_id?, offset?, limit? }
external.post('/scan-verify', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    keyword?: string;
    target_group_id?: number;
    dry_run?: boolean;
    source_group_id?: number;
    offset?: number;
    limit?: number;
    patterns?: string[];
  };

  const keyword = (body.keyword || '').trim();
  if (!keyword) return fail('BAD_REQUEST', '缺少 keyword 参数（如: openai）', 400);

  const targetGroupId = body.target_group_id;
  if (!body.dry_run && !targetGroupId) {
    return fail('BAD_REQUEST', '缺少 target_group_id 参数', 400);
  }

  const dryRun = !!body.dry_run;

  // Verify target group exists (skip for dry_run without group_id)
  if (targetGroupId) {
    const group = await first<{ id: number }>(c.env.DB, 'SELECT id FROM groups WHERE id = ?', [targetGroupId]);
    if (!group) return fail('NOT_FOUND', '目标分组不存在', 404);
  }

  // Pagination: conservative limits to avoid Microsoft rate limits
  const offset = Math.max(body.offset ?? 0, 0);
  const limit = Math.min(Math.max(body.limit ?? 10, 1), 15); // max 15 per batch

  // Fetch accounts
  let sql = 'SELECT * FROM accounts WHERE status != ?';
  const params: unknown[] = ['disabled'];
  if (body.source_group_id) {
    sql += ' AND group_id = ?';
    params.push(body.source_group_id);
  }
  sql += ' ORDER BY id';
  const allAccounts = await query<AccountRow>(c.env.DB, sql, params);

  const totalAll = allAccounts.length;
  const accounts = allAccounts.slice(offset, offset + limit);
  const hasMore = offset + limit < totalAll;

  if (!accounts.length) {
    return ok({ total: totalAll, matched: 0, moved: 0, failed: 0, has_more: false, items: [] }, '没有可扫描的账号');
  }

  // Scan accounts sequentially with delay to avoid Microsoft rate limits
  const items: Awaited<ReturnType<typeof scanAccount>>[] = [];
  let matched = 0;
  let moved = 0;
  let failed = 0;
  let rateLimited = 0;

  for (let i = 0; i < accounts.length; i++) {
    const acc = accounts[i];
    const result = await scanAccount(c.env.DB, acc, keyword, targetGroupId ?? 0, dryRun, body.patterns);
    items.push(result);
    if (result.matched) matched++;
    if (result.moved) moved++;
    if (result.error) failed++;
    if (result.error?.includes('429')) rateLimited++;

    // Delay between accounts to protect against Microsoft throttling
    // Skip delay after the last account
    if (i < accounts.length - 1) {
      await sleep(ACCOUNT_DELAY_MS);
    }
  }

  return ok({
    keyword,
    dry_run: dryRun,
    total: totalAll,
    offset,
    limit,
    has_more: hasMore,
    next_offset: hasMore ? offset + limit : null,
    scanned: accounts.length,
    matched,
    moved,
    failed,
    rate_limited: rateLimited,
    delay_ms: ACCOUNT_DELAY_MS,
    items,
  });
});

// POST /api/external/search-mails - cross-account read-only mail search
// Body: { query, mode?, folders?, top_per_folder?, source_group_id?, offset?, limit? }
external.post('/search-mails', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    query?: string;
    mode?: SearchMode;
    folders?: string[];
    top_per_folder?: number;
    pages_per_folder?: number;
    source_group_id?: number;
    offset?: number;
    limit?: number;
  };

  const searchQuery = (body.query || '').trim();
  if (!searchQuery) return fail('BAD_REQUEST', '缺少 query 参数', 400);

  const mode = normalizeSearchMode(body.mode);
  const folders = normalizeSearchFolders(body.folders);
  if (!folders.length) return fail('BAD_REQUEST', 'folders 参数无效', 400);

  const topPerFolder = Math.min(Math.max(body.top_per_folder ?? 25, 1), 50);
  const pagesPerFolder = Math.min(Math.max(body.pages_per_folder ?? 1, 1), 5);
  const offset = Math.max(body.offset ?? 0, 0);
  const perAccountRequests = 1 + folders.length * pagesPerFolder;
  const maxLimitByBudget = Math.max(1, Math.floor(40 / perAccountRequests));
  const requestedLimit = body.limit ?? Math.min(5, maxLimitByBudget);
  const limit = Math.min(Math.max(requestedLimit, 1), maxLimitByBudget, 10);

  let sql = 'SELECT * FROM accounts WHERE status != ?';
  const params: unknown[] = ['disabled'];
  if (body.source_group_id) {
    sql += ' AND group_id = ?';
    params.push(body.source_group_id);
  }
  sql += ' ORDER BY id';
  const allAccounts = await query<AccountRow>(c.env.DB, sql, params);

  const totalAll = allAccounts.length;
  const accounts = allAccounts.slice(offset, offset + limit);
  const hasMore = offset + limit < totalAll;

  if (!accounts.length) {
    return ok({
      query: searchQuery,
      mode,
      folders,
      top_per_folder: topPerFolder,
      pages_per_folder: pagesPerFolder,
      per_account_requests: perAccountRequests,
      max_limit: maxLimitByBudget,
      searched_messages_hint: `最多每账号搜索 ${folders.length * pagesPerFolder * topPerFolder} 封邮件`,
      total: totalAll,
      offset,
      limit,
      scanned: 0,
      matched_accounts: 0,
      failed: 0,
      rate_limited: 0,
      has_more: false,
      next_offset: null,
      items: [],
    }, '没有可搜索的账号');
  }

  const items: SearchAccountResult[] = [];
  let matchedAccounts = 0;
  let failed = 0;
  let rateLimited = 0;

  for (let i = 0; i < accounts.length; i++) {
    const result = await searchAccountMails(c.env.DB, accounts[i], {
      query: searchQuery,
      mode,
      folders,
      topPerFolder,
      pagesPerFolder,
    });
    items.push(result);
    if (result.matched) matchedAccounts++;
    if (result.error) failed++;
    if (result.error?.includes('429')) rateLimited++;

    if (i < accounts.length - 1) {
      await sleep(ACCOUNT_DELAY_MS);
    }
  }

  return ok({
    query: searchQuery,
    mode,
    folders,
    top_per_folder: topPerFolder,
    pages_per_folder: pagesPerFolder,
    per_account_requests: perAccountRequests,
    max_limit: maxLimitByBudget,
    searched_messages_hint: `最多每账号搜索 ${folders.length * pagesPerFolder * topPerFolder} 封邮件`,
    total: totalAll,
    offset,
    limit,
    scanned: accounts.length,
    matched_accounts: matchedAccounts,
    failed,
    rate_limited: rateLimited,
    has_more: hasMore,
    next_offset: hasMore ? offset + limit : null,
    delay_ms: ACCOUNT_DELAY_MS,
    items,
  });
});

export default external;
