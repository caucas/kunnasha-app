import crypto from 'node:crypto';
import { isValidFaidaId, type Faida } from './faida.js';
import { serializeFaidaToMarkdown } from './markdown.js';

const GITHUB_API_BASE = 'https://api.github.com';
const REPO_SEGMENT_RE = /^(?!\.{1,2}$)[a-zA-Z0-9_.-]+$/;
const DEFAULT_MAX_CONFLICT_RETRIES = 3;

function isValidRepoSlug(repo: string): boolean {
  const parts = repo.split('/');
  return (
    parts.length === 2 &&
    REPO_SEGMENT_RE.test(parts[0] ?? '') &&
    REPO_SEGMENT_RE.test(parts[1] ?? '')
  );
}

function encodeBranchRef(branch: string): string {
  return branch
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export interface GitHubConfig {
  token: string;
  repo: string;
  branch: string;
}

export class GitHubSyncError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'GitHubSyncError';
    this.status = status;
  }
}

export type ReadIndexResult =
  | { notModified: true; fawaid: null; etag: string | null }
  | { notModified: false; fawaid: Faida[]; etag: string | null };

export type FaidaChangeAction =
  | { action: 'upsert'; faida: Faida; commitMessage: string }
  | { action: 'delete'; id: string; commitMessage: string };

export type FaidaMutator = (currentFawaid: Faida[]) => {
  nextFawaid: Faida[];
  change: FaidaChangeAction;
};

export interface CommitFaidaResult {
  commitSha: string;
  etag: string;
  fawaid: Faida[];
  change: FaidaChangeAction;
}

interface GitHubOptions {
  config?: GitHubConfig;
  fetchImpl?: typeof fetch;
}

export function getGitHubConfigFromEnv(): GitHubConfig {
  const token = process.env.GITHUB_TOKEN?.trim() ?? '';
  const repo = process.env.GITHUB_DATA_REPO?.trim() ?? '';
  const branch = process.env.GITHUB_DATA_BRANCH?.trim() || 'main';

  if (!token || !repo) {
    throw new GitHubSyncError(503, 'إعدادات مستودع GitHub غير مكتملة على الخادم');
  }

  if (!isValidRepoSlug(repo)) {
    throw new GitHubSyncError(500, 'اسم مستودع البيانات غير صالح');
  }

  return { token, repo, branch };
}

export function assertValidFaidaId(id: unknown): string {
  if (!isValidFaidaId(id)) {
    throw new GitHubSyncError(400, 'معرّف الفائدة غير صالح');
  }
  return id;
}

export function computeGitBlobEtag(content: string): string {
  const bytes = Buffer.from(content, 'utf8');
  const header = Buffer.from(`blob ${bytes.byteLength}\0`, 'utf8');
  const sha = crypto.createHash('sha1').update(header).update(bytes).digest('hex');
  return `"${sha}"`;
}

function buildHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'kunnasha-app',
    ...extra,
  };
}

function parseIndexPayload(rawText: string): Faida[] {
  if (!rawText.trim()) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText) as unknown;
  } catch {
    throw new GitHubSyncError(502, 'تنسيق ملف الفهرس غير صالح');
  }

  if (Array.isArray(parsed)) {
    return parsed as Faida[];
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.fawaid)) {
      return obj.fawaid as Faida[];
    }
    if (typeof obj.content === 'string' && obj.encoding === 'base64') {
      const decoded = Buffer.from(obj.content, 'base64').toString('utf8');
      return parseIndexPayload(decoded);
    }
  }

  throw new GitHubSyncError(502, 'تنسيق ملف الفهرس غير صالح');
}

function sortFawaidCanonical(fawaid: readonly Faida[]): Faida[] {
  return [...fawaid].sort((a, b) => {
    const cmp = b.createdAt.localeCompare(a.createdAt);
    if (cmp !== 0) {
      return cmp;
    }
    return a.id.localeCompare(b.id);
  });
}

async function readIndexAtRef(
  ref: string,
  config: GitHubConfig,
  fetchImpl: typeof fetch,
  ifNoneMatch?: string | null,
): Promise<ReadIndexResult> {
  const url = `${GITHUB_API_BASE}/repos/${config.repo}/contents/index.json?ref=${encodeURIComponent(ref)}`;
  const extraHeaders: Record<string, string> = {
    Accept: 'application/vnd.github.raw+json',
  };
  if (ifNoneMatch) {
    extraHeaders['If-None-Match'] = ifNoneMatch;
  }

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: buildHeaders(config.token, extraHeaders),
  });

  if (response.status === 304) {
    return {
      notModified: true,
      fawaid: null,
      etag: response.headers.get('etag') ?? ifNoneMatch ?? null,
    };
  }

  if (response.status === 404) {
    return {
      notModified: false,
      fawaid: [],
      etag: null,
    };
  }

  if (!response.ok) {
    throw new GitHubSyncError(
      response.status === 401 || response.status === 403 ? 502 : response.status,
      'تعذّرت قراءة البيانات من GitHub',
    );
  }

  const text = await response.text();
  const fawaid = sortFawaidCanonical(parseIndexPayload(text));
  return {
    notModified: false,
    fawaid,
    etag: response.headers.get('etag'),
  };
}

export async function readIndex(
  options: GitHubOptions & { ifNoneMatch?: string | null } = {},
): Promise<ReadIndexResult> {
  const config = options.config ?? getGitHubConfigFromEnv();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  return readIndexAtRef(config.branch, config, fetchImpl, options.ifNoneMatch);
}

interface GitTreeEntry {
  path: string;
  mode: '100644';
  type: 'blob';
  content?: string;
  sha?: null;
}

export async function commitFaidaChange(
  mutator: FaidaMutator,
  options: GitHubOptions & { maxRetries?: number } = {},
): Promise<CommitFaidaResult> {
  const config = options.config ?? getGitHubConfigFromEnv();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_CONFLICT_RETRIES;

  const encodedBranch = encodeBranchRef(config.branch);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    // 1. Read branch ref -> headSha
    const refUrl = `${GITHUB_API_BASE}/repos/${config.repo}/git/ref/heads/${encodedBranch}`;
    const refRes = await fetchImpl(refUrl, {
      method: 'GET',
      headers: buildHeaders(config.token),
    });

    if (refRes.status === 404 || refRes.status === 409) {
      throw new GitHubSyncError(
        409,
        'مستودع البيانات فارغ أو لا يحتوي على فرع مهيّأ بعد',
      );
    }

    if (!refRes.ok) {
      throw new GitHubSyncError(502, 'تعذّر الوصول إلى فرع مستودع GitHub');
    }

    const refJson = (await refRes.json()) as { object?: { sha?: string } };
    const headSha = refJson.object?.sha;
    if (!headSha) {
      throw new GitHubSyncError(502, 'استجابة غير صالحة من GitHub عند قراءة الفرع');
    }

    // 2. Read commit -> baseTreeSha
    const commitUrl = `${GITHUB_API_BASE}/repos/${config.repo}/git/commits/${headSha}`;
    const commitRes = await fetchImpl(commitUrl, {
      method: 'GET',
      headers: buildHeaders(config.token),
    });

    if (!commitRes.ok) {
      throw new GitHubSyncError(502, 'تعذّرت قراءة آخر التزام من GitHub');
    }

    const commitJson = (await commitRes.json()) as { tree?: { sha?: string } };
    const baseTreeSha = commitJson.tree?.sha;
    if (!baseTreeSha) {
      throw new GitHubSyncError(502, 'استجابة غير صالحة من GitHub عند قراءة الشجرة');
    }

    // 3. Read current index.json at headSha (404 -> [])
    const indexRead = await readIndexAtRef(headSha, config, fetchImpl);
    const currentFawaid = indexRead.notModified ? [] : indexRead.fawaid;

    // 4. Apply domain mutation and strictly validate ID against path traversal
    const { nextFawaid, change } = mutator(currentFawaid);
    const targetId =
      change.action === 'upsert'
        ? assertValidFaidaId(change.faida.id)
        : assertValidFaidaId(change.id);

    // Idempotent DELETE: if the target ID is already absent from index.json,
    // never send `{ sha: null }` for a non-existent path to GitHub's Git Trees API.
    if (
      change.action === 'delete' &&
      !currentFawaid.some((item) => item.id === targetId)
    ) {
      const sortedCurrent = sortFawaidCanonical(currentFawaid);
      const currentContent = `${JSON.stringify(sortedCurrent, null, 2)}\n`;
      return {
        commitSha: headSha,
        etag: indexRead.etag ?? computeGitBlobEtag(currentContent),
        fawaid: sortedCurrent,
        change,
      };
    }

    const sortedNext = sortFawaidCanonical(nextFawaid);
    const indexContent = `${JSON.stringify(sortedNext, null, 2)}\n`;
    const mdPath = `fawaid/${targetId}.md`;

    const indexTreeEntry: GitTreeEntry = {
      path: 'index.json',
      mode: '100644',
      type: 'blob',
      content: indexContent,
    };

    const treeEntries: GitTreeEntry[] = [
      indexTreeEntry,
      change.action === 'upsert'
        ? {
            path: mdPath,
            mode: '100644',
            type: 'blob',
            content: serializeFaidaToMarkdown(change.faida),
          }
        : {
            path: mdPath,
            mode: '100644',
            type: 'blob',
            sha: null,
          },
    ];

    // 5. Create atomic tree
    const treeUrl = `${GITHUB_API_BASE}/repos/${config.repo}/git/trees`;
    let treeRes = await fetchImpl(treeUrl, {
      method: 'POST',
      headers: buildHeaders(config.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeEntries,
      }),
    });

    // If a markdown file was manually removed from the repo while still listed in
    // index.json, GitHub returns 422 for `sha: null`. Heal by updating index.json alone.
    if (change.action === 'delete' && treeRes.status === 422) {
      treeRes = await fetchImpl(treeUrl, {
        method: 'POST',
        headers: buildHeaders(config.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: [indexTreeEntry],
        }),
      });
    }

    if (!treeRes.ok) {
      throw new GitHubSyncError(502, 'تعذّر إنشاء شجرة الملفات على GitHub');
    }

    const treeJson = (await treeRes.json()) as { sha?: string };
    const newTreeSha = treeJson.sha;
    if (!newTreeSha) {
      throw new GitHubSyncError(502, 'استجابة غير صالحة من GitHub بعد إنشاء الشجرة');
    }

    // 6. Create single atomic commit
    const createCommitUrl = `${GITHUB_API_BASE}/repos/${config.repo}/git/commits`;
    const createCommitRes = await fetchImpl(createCommitUrl, {
      method: 'POST',
      headers: buildHeaders(config.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        message: change.commitMessage,
        tree: newTreeSha,
        parents: [headSha],
      }),
    });

    if (!createCommitRes.ok) {
      throw new GitHubSyncError(502, 'تعذّر إنشاء الالتزام على GitHub');
    }

    const createdCommitJson = (await createCommitRes.json()) as { sha?: string };
    const newCommitSha = createdCommitJson.sha;
    if (!newCommitSha) {
      throw new GitHubSyncError(502, 'استجابة غير صالحة من GitHub بعد إنشاء الالتزام');
    }

    // 7. Update branch ref (fast-forward only, retry on 422 ref conflict)
    const updateRefUrl = `${GITHUB_API_BASE}/repos/${config.repo}/git/refs/heads/${encodedBranch}`;
    const updateRefRes = await fetchImpl(updateRefUrl, {
      method: 'PATCH',
      headers: buildHeaders(config.token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        sha: newCommitSha,
        force: false,
      }),
    });

    if (updateRefRes.status === 422) {
      if (attempt < maxRetries) {
        continue;
      }
      throw new GitHubSyncError(
        409,
        'تعارض في التحديث المتزامن على GitHub — يرجى إعادة المحاولة',
      );
    }

    if (!updateRefRes.ok) {
      throw new GitHubSyncError(502, 'تعذّر تحديث الفرع على GitHub');
    }

    return {
      commitSha: newCommitSha,
      etag: computeGitBlobEtag(indexContent),
      fawaid: sortedNext,
      change,
    };
  }

  throw new GitHubSyncError(409, 'تعارض في التحديث المتزامن على GitHub');
}
