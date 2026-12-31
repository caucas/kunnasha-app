// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Faida } from './faida.js';
import {
  commitFaidaChange,
  GitHubSyncError,
  readIndex,
  type GitHubConfig,
} from './github.js';

const TEST_CONFIG: GitHubConfig = {
  token: 'ghp_test_token',
  repo: 'caucas/kunnasha-data',
  branch: 'main',
};

const SAMPLE_FAIDA: Faida = {
  id: 'f_20261231_abc12',
  title: 'ضابطُ النِّيَّةِ',
  content: 'إنَّما الأعمالُ بالنِّيَّاتِ.',
  category: 'حديث',
  book: 'جامع العلوم والحكم',
  author: 'ابن رجب الحنبلي',
  tags: ['النية'],
  favorite: true,
  createdAt: '2026-12-31T10:00:00.000Z',
  updatedAt: '2026-12-31T10:00:00.000Z',
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

describe('api/_lib/github', () => {
  it('reads an empty repo (404 on index.json) cleanly as an empty array', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 }),
    );

    const result = await readIndex({ config: TEST_CONFIG, fetchImpl: fetchMock });

    expect(result).toEqual({
      notModified: false,
      fawaid: [],
      etag: null,
    });
  });

  it('forwards If-None-Match and returns notModified on 304', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(null, { status: 304, headers: { ETag: '"etag-v1"' } }),
    );

    const result = await readIndex({
      config: TEST_CONFIG,
      fetchImpl: fetchMock,
      ifNoneMatch: '"etag-v1"',
    });

    expect(result).toEqual({
      notModified: true,
      fawaid: null,
      etag: '"etag-v1"',
    });

    const init = fetchMock.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string>;
    expect(headers['If-None-Match']).toBe('"etag-v1"');
  });

  it('creates an atomic single commit containing both fawaid/<id>.md and index.json', async () => {
    let capturedTreeBody: { base_tree: string; tree: Array<Record<string, unknown>> } | null =
      null;
    let capturedRefBody: { sha: string; force: boolean } | null = null;

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      const method = init?.method ?? 'GET';

      if (method === 'GET' && target.endsWith('/git/ref/heads/main')) {
        return jsonResponse({ object: { sha: 'head-sha-1' } });
      }
      if (method === 'GET' && target.endsWith('/git/commits/head-sha-1')) {
        return jsonResponse({ tree: { sha: 'tree-sha-1' } });
      }
      if (method === 'GET' && target.includes('/contents/index.json?ref=head-sha-1')) {
        return new Response(null, { status: 404 });
      }
      if (method === 'POST' && target.endsWith('/git/trees')) {
        capturedTreeBody = JSON.parse(String(init?.body)) as typeof capturedTreeBody;
        return jsonResponse({ sha: 'tree-sha-2' }, 201);
      }
      if (method === 'POST' && target.endsWith('/git/commits')) {
        return jsonResponse({ sha: 'commit-sha-2' }, 201);
      }
      if (method === 'PATCH' && target.endsWith('/git/refs/heads/main')) {
        capturedRefBody = JSON.parse(String(init?.body)) as typeof capturedRefBody;
        return jsonResponse({ object: { sha: 'commit-sha-2' } });
      }
      throw new Error(`Unexpected request: ${method} ${target}`);
    });

    const result = await commitFaidaChange(
      (current) => ({
        nextFawaid: [SAMPLE_FAIDA, ...current],
        change: {
          action: 'upsert',
          faida: SAMPLE_FAIDA,
          commitMessage: `Add faida ${SAMPLE_FAIDA.id}`,
        },
      }),
      { config: TEST_CONFIG, fetchImpl: fetchMock },
    );

    expect(result.commitSha).toBe('commit-sha-2');
    expect(result.fawaid).toHaveLength(1);
    expect(result.etag).toMatch(/^"[a-f0-9]{40}"$/);
    expect(capturedRefBody).toEqual({ sha: 'commit-sha-2', force: false });

    const treeEntries = capturedTreeBody!.tree;
    expect(treeEntries).toHaveLength(2);
    expect(treeEntries.find((entry) => entry.path === 'index.json')?.content).toContain(
      SAMPLE_FAIDA.id,
    );
    const mdEntry = treeEntries.find(
      (entry) => entry.path === `fawaid/${SAMPLE_FAIDA.id}.md`,
    );
    expect(mdEntry?.content).toContain('title: "ضابطُ النِّيَّةِ"');
    expect(mdEntry?.content).toContain('إنَّما الأعمالُ بالنِّيَّاتِ.');
  });

  it('deletes fawaid/<id>.md with sha: null alongside updated index.json in one atomic commit', async () => {
    let capturedTreeEntries: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      const method = init?.method ?? 'GET';

      if (method === 'GET' && target.endsWith('/git/ref/heads/main')) {
        return jsonResponse({ object: { sha: 'head-del-1' } });
      }
      if (method === 'GET' && target.endsWith('/git/commits/head-del-1')) {
        return jsonResponse({ tree: { sha: 'tree-del-1' } });
      }
      if (method === 'GET' && target.includes('/contents/index.json')) {
        return new Response(JSON.stringify([SAMPLE_FAIDA]), { status: 200 });
      }
      if (method === 'POST' && target.endsWith('/git/trees')) {
        const parsed = JSON.parse(String(init?.body)) as {
          tree: Array<Record<string, unknown>>;
        };
        capturedTreeEntries = parsed.tree;
        return jsonResponse({ sha: 'tree-del-2' }, 201);
      }
      if (method === 'POST' && target.endsWith('/git/commits')) {
        return jsonResponse({ sha: 'commit-del-2' }, 201);
      }
      if (method === 'PATCH' && target.endsWith('/git/refs/heads/main')) {
        return jsonResponse({ object: { sha: 'commit-del-2' } });
      }
      throw new Error(`Unexpected request: ${method} ${target}`);
    });

    const result = await commitFaidaChange(
      (current) => ({
        nextFawaid: current.filter((item) => item.id !== SAMPLE_FAIDA.id),
        change: {
          action: 'delete',
          id: SAMPLE_FAIDA.id,
          commitMessage: `Delete faida ${SAMPLE_FAIDA.id}`,
        },
      }),
      { config: TEST_CONFIG, fetchImpl: fetchMock },
    );

    expect(result.fawaid).toEqual([]);
    const deletedMdEntry = capturedTreeEntries.find(
      (entry) => entry.path === `fawaid/${SAMPLE_FAIDA.id}.md`,
    );
    expect(deletedMdEntry).toEqual({
      path: `fawaid/${SAMPLE_FAIDA.id}.md`,
      mode: '100644',
      type: 'blob',
      sha: null,
    });
  });

  it('retries automatically on 422 ref conflict up to 3 times and succeeds on latest head', async () => {
    let refPatchCalls = 0;

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      const method = init?.method ?? 'GET';

      if (method === 'GET' && target.endsWith('/git/ref/heads/main')) {
        return jsonResponse({ object: { sha: `head-${refPatchCalls + 1}` } });
      }
      if (method === 'GET' && target.includes('/git/commits/head-')) {
        return jsonResponse({ tree: { sha: `tree-${refPatchCalls + 1}` } });
      }
      if (method === 'GET' && target.includes('/contents/index.json')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (method === 'POST' && target.endsWith('/git/trees')) {
        return jsonResponse({ sha: `new-tree-${refPatchCalls + 1}` }, 201);
      }
      if (method === 'POST' && target.endsWith('/git/commits')) {
        return jsonResponse({ sha: `new-commit-${refPatchCalls + 1}` }, 201);
      }
      if (method === 'PATCH' && target.endsWith('/git/refs/heads/main')) {
        refPatchCalls += 1;
        if (refPatchCalls <= 2) {
          return jsonResponse({ message: 'Update is not a fast forward' }, 422);
        }
        return jsonResponse({ object: { sha: `new-commit-${refPatchCalls}` } });
      }
      throw new Error(`Unexpected request: ${method} ${target}`);
    });

    const result = await commitFaidaChange(
      (current) => ({
        nextFawaid: [SAMPLE_FAIDA, ...current],
        change: {
          action: 'upsert',
          faida: SAMPLE_FAIDA,
          commitMessage: 'Retry test',
        },
      }),
      { config: TEST_CONFIG, fetchImpl: fetchMock, maxRetries: 3 },
    );

    expect(refPatchCalls).toBe(3);
    expect(result.commitSha).toBe('new-commit-3');
  });

  it('rejects path-traversal or malformed faida IDs before mutating GitHub tree', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      const method = init?.method ?? 'GET';

      if (method === 'GET' && target.endsWith('/git/ref/heads/main')) {
        return jsonResponse({ object: { sha: 'head-1' } });
      }
      if (method === 'GET' && target.endsWith('/git/commits/head-1')) {
        return jsonResponse({ tree: { sha: 'tree-1' } });
      }
      if (method === 'GET' && target.includes('/contents/index.json')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      throw new Error(`Should never reach write endpoint: ${method} ${target}`);
    });

    await expect(
      commitFaidaChange(
        (current) => ({
          nextFawaid: current,
          change: {
            action: 'delete',
            id: '../index',
            commitMessage: 'Evil delete',
          },
        }),
        { config: TEST_CONFIG, fetchImpl: fetchMock },
      ),
    ).rejects.toBeInstanceOf(GitHubSyncError);

    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).endsWith('/git/trees')),
    ).toBe(false);
  });
});
