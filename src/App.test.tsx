import { strFromU8, unzipSync } from 'fflate';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { MOCK_FAWAID } from './data/mockFawaid';
import { db, enqueueOutboxOperation } from './db/database';
import {
  THEME_COLOR_DARK,
  THEME_COLOR_LIGHT,
  THEME_STORAGE_KEY,
} from './hooks/useTheme';
import { CATEGORIES, type Faida } from './types/faida';

const FIXED_TEST_DATE = new Date(2026, 11, 31, 10, 0, 0);

async function renderLoadedApp() {
  const result = render(<App referenceDate={FIXED_TEST_DATE} />);
  await screen.findByRole('heading', { name: 'فائدة اليوم' });
  return result;
}

describe('كُنّاشة الفوائد — App Integration', () => {
  it('loads seeded IndexedDB data and switches across all 3 tabs', async () => {
    const user = userEvent.setup();
    await renderLoadedApp();

    expect(
      screen.getByRole('heading', { level: 1, name: 'كُنّاشة الفوائد' }),
    ).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
    await user.click(within(nav).getByRole('button', { name: 'المكتبة' }));
    expect(screen.getByRole('heading', { level: 2, name: 'المكتبة' })).toBeInTheDocument();
    for (const category of CATEGORIES) {
      expect(
        within(screen.getByRole('group', { name: 'تصفية حسب القسم' })).getByRole(
          'button',
          { name: category },
        ),
      ).toBeInTheDocument();
    }

    await user.click(within(nav).getByRole('button', { name: 'الكتب' }));
    expect(screen.getByRole('heading', { level: 2, name: 'الكتب' })).toBeInTheDocument();
    expect(screen.getByText('جامع العلوم والحكم')).toBeInTheDocument();
    expect(screen.getByText('فائدتان')).toBeInTheDocument();
  });

  it('creates a new faida manually with validation, book autocomplete, tags, and shows it on Home and Books', async () => {
    const user = userEvent.setup();
    await renderLoadedApp();

    await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
    const dialog = screen.getByRole('dialog');

    // AI tab opens with photo/text sub-modes and switches cleanly back to Manual
    const aiTab = within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' });
    const manualTab = within(dialog).getByRole('tab', { name: 'يدوياً' });
    expect(manualTab).toHaveAttribute('aria-selected', 'true');
    await user.click(aiTab);
    expect(aiTab).toHaveAttribute('aria-selected', 'true');
    expect(
      within(dialog).getByRole('button', { name: 'صورة صفحة' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'نص أو ملخص' }),
    ).toBeInTheDocument();
    await user.click(manualTab);

    // Attempt empty submit -> Arabic validation messages
    await user.click(within(dialog).getByRole('button', { name: 'حفظ الفائدة' }));
    expect(within(dialog).getByText('يرجى إدخال عنوان الفائدة')).toBeInTheDocument();
    expect(within(dialog).getByText('يرجى إدخال نص الفائدة')).toBeInTheDocument();

    const titleInput = within(dialog).getByLabelText(/عنوان الفائدة/);
    const contentInput = within(dialog).getByLabelText(/نص الفائدة/);
    const bookInput = within(dialog).getByLabelText('الكتاب');
    const authorInput = within(dialog).getByLabelText('المؤلف');
    const sourceRefInput = within(dialog).getByLabelText('الجزء / الصفحة');
    const tagsInput = within(dialog).getByLabelText('الوسوم');
    const commentInput = within(dialog).getByLabelText('تعليقي الشخصي');

    // Verify mobile-safe >= 16px inputs
    expect(titleInput).toHaveClass('text-base');
    expect(contentInput).toHaveClass('text-base');
    expect(bookInput).toHaveClass('text-base');

    // Test autocomplete: choosing an existing book fills its author automatically
    await user.click(bookInput);
    await user.click(within(dialog).getByRole('button', { name: 'زاد المستقنع' }));
    expect(bookInput).toHaveValue('زاد المستقنع');
    expect(authorInput).toHaveValue('شرف الدين موسى الحجّاوي');

    // Now enter a brand new book and author to verify Books grouping updates
    await user.clear(bookInput);
    await user.type(bookInput, 'الرسالة المستطرفة');
    await user.clear(authorInput);
    await user.type(authorInput, 'محمد بن جعفر الكتاني');

    await user.type(titleInput, 'فائدةٌ في شَروطِ الرِّوايةِ');
    await user.type(
      contentInput,
      'مِن آدابِ طَلبِ الحديثِ العِنايةُ بضَبطِ الأسماءِ والرِّوايةِ المُتقَنةِ.',
    );
    await user.click(
      within(within(dialog).getByRole('group', { name: 'القسم' })).getByRole('button', {
        name: 'حديث',
      }),
    );
    await user.type(sourceRefInput, 'ص ٥٥');

    // Add tags via Enter and Arabic comma with # stripping — Enter must NOT submit the form
    await user.type(tagsInput, '#مصطلح الحديث{Enter}{Enter}#الضبط،');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'إزالة وسم مصطلح الحديث' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'إزالة وسم الضبط' }),
    ).toBeInTheDocument();

    await user.type(commentInput, 'تُراجع عند دراسة المصطلح.');
    await user.click(within(dialog).getByRole('switch'));

    await user.click(within(dialog).getByRole('button', { name: 'حفظ الفائدة' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Appears immediately in أُضيف حديثاً on Home
    const recentSection = screen.getByRole('region', { name: 'أُضيف حديثاً' });
    expect(
      await within(recentSection).findByText('فائدةٌ في شَروطِ الرِّوايةِ'),
    ).toBeInTheDocument();

    // Appears in الكتب tab
    const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
    await user.click(within(nav).getByRole('button', { name: 'الكتب' }));
    expect(screen.getByText('الرسالة المستطرفة')).toBeInTheDocument();
    expect(screen.getByText('محمد بن جعفر الكتاني')).toBeInTheDocument();
  });

  it('finds a created vocalized faida using unvocalized search with ه instead of ة and highlights matches', async () => {
    const user = userEvent.setup();
    await renderLoadedApp();

    // Create a vocalized faida containing الرِّوايةِ
    await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
    const addDialog = screen.getByRole('dialog');
    await user.type(
      within(addDialog).getByLabelText(/عنوان الفائدة/),
      'ضابطُ الرِّوايةِ المُتقَنةِ',
    );
    await user.type(
      within(addDialog).getByLabelText(/نص الفائدة/),
      'العِنايةُ بِالرِّوايةِ الصَّحيحةِ أساسُ التحقيقِ العِلميِّ.',
    );
    await user.click(within(addDialog).getByRole('button', { name: 'حفظ الفائدة' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Search without diacritics and with ه instead of ة
    const searchInput = screen.getByPlaceholderText('ابحث في الفوائد والكتب والوسوم...');
    await user.type(searchInput, 'الروايه المتقنه');

    expect(screen.getByRole('heading', { name: 'نتائج البحث' })).toBeInTheDocument();
    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(1);

    const marks = articles[0]!.querySelectorAll('mark');
    expect(marks.length).toBeGreaterThanOrEqual(2);
    expect(Array.from(marks).map((node) => node.textContent)).toContain('الرِّوايةِ');
    expect(Array.from(marks).map((node) => node.textContent)).toContain('المُتقَنةِ');

    // Opening the search result also highlights inside FaidaDetailSheet
    await user.click(within(articles[0]!).getByRole('button'));
    const detailDialog = screen.getByRole('dialog');
    const detailMarks = detailDialog.querySelectorAll('mark');
    expect(detailMarks.length).toBeGreaterThanOrEqual(2);
  });

  it('edits a faida, toggles favorite, filters Library by clicked tag, and deletes via built-in confirmation', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, 'confirm');

    await renderLoadedApp();

    // Open first faida (نحو)
    await user.click(
      screen.getByRole('button', {
        name: /ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ/,
      }),
    );
    let detailDialog = screen.getByRole('dialog');

    // Toggle favorite off and verify visual pressed state updates live
    const favButton = within(detailDialog).getByRole('button', { name: 'المفضلة' });
    expect(favButton).toHaveAttribute('aria-pressed', 'true');
    await user.click(favButton);
    await waitFor(() => {
      expect(favButton).toHaveAttribute('aria-pressed', 'false');
    });

    // Click تعديل -> opens edit modal without AI/Manual tabs
    await user.click(within(detailDialog).getByRole('button', { name: 'تعديل' }));
    const editDialog = screen.getByRole('dialog', { name: 'تعديل الفائدة' });
    expect(within(editDialog).queryByRole('tablist')).not.toBeInTheDocument();

    const titleField = within(editDialog).getByLabelText(/عنوان الفائدة/);
    await user.clear(titleField);
    await user.type(titleField, 'ضابِطُ الإعرابِ التقديريِّ (مُنقَّح)');
    await user.click(within(editDialog).getByRole('button', { name: 'حفظ التعديلات' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'تعديل الفائدة' })).not.toBeInTheDocument();
    });

    // Updated title reflects immediately in detail sheet
    detailDialog = screen.getByRole('dialog');
    expect(
      within(detailDialog).getByRole('heading', {
        name: 'ضابِطُ الإعرابِ التقديريِّ (مُنقَّح)',
      }),
    ).toBeInTheDocument();

    // Clicking a tag closes detail sheet and navigates to المكتبة filtered by that tag
    await user.click(
      within(detailDialog).getByRole('button', { name: 'تصفية المكتبة حسب وسم المقصور' }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'المكتبة' })).toBeInTheDocument();
    expect(screen.getByText('الوسم المفعّل: #المقصور')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);

    // Clear tag filter and verify sort order toggle (الأقدم vs الأحدث)
    await user.click(screen.getByRole('button', { name: 'إلغاء تصفية وسم المقصور' }));
    expect(screen.getAllByRole('article')).toHaveLength(MOCK_FAWAID.length);

    await user.click(screen.getByRole('button', { name: 'الأقدم' }));
    const oldestFirstCards = screen.getAllByRole('article');
    expect(oldestFirstCards[0]).toHaveTextContent(
      'عَلامةُ العِلمِ النَّافعِ وثمرتُهُ في طالبِ العِلمِ',
    );

    // Reopen the edited faida and delete via inline confirmation dialog
    await user.click(
      screen.getByRole('button', { name: /ضابِطُ الإعرابِ التقديريِّ \(مُنقَّح\)/ }),
    );
    detailDialog = screen.getByRole('dialog');
    await user.click(within(detailDialog).getByRole('button', { name: 'حذف' }));

    const confirmBox = within(detailDialog).getByRole('alertdialog');
    expect(within(confirmBox).getByText('حذف الفائدة؟')).toBeInTheDocument();
    await user.click(within(confirmBox).getByRole('button', { name: 'تأكيد الحذف' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(
      screen.queryByText('ضابِطُ الإعرابِ التقديريِّ (مُنقَّح)'),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(MOCK_FAWAID.length - 1);

    confirmSpy.mockRestore();
  });

  it('toggles light/dark theme, updates theme-color meta, and persists preference in localStorage', async () => {
    const user = userEvent.setup();
    const { unmount } = await renderLoadedApp();

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    ).toBe(THEME_COLOR_LIGHT);

    await user.click(screen.getByRole('button', { name: 'التبديل إلى الوضع الداكن' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    ).toBe(THEME_COLOR_DARK);

    unmount();
    document.documentElement.classList.remove('dark');

    await renderLoadedApp();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    ).toBe(THEME_COLOR_DARK);

    await user.click(screen.getByRole('button', { name: 'التبديل إلى الوضع الفاتح' }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    ).toBe(THEME_COLOR_LIGHT);
  });

  it('handles SyncSheet login, cloud pull, offline creation queuing, and automatic flush when back online', async () => {
    const user = userEvent.setup();
    let isAuthenticated = false;
    let isOnline = true;
    const pushedCreates: unknown[] = [];

    const cloudFawaid = [
      {
        id: 'f_20261231_cld99',
        title: 'فائدة سحابية من GitHub',
        content: 'النَّصُّ المجلوبُ مِن المستودعِ السَّحابيِّ.',
        category: 'فقه',
        book: 'المغني',
        author: 'ابن قدامة',
        tags: ['فقه'],
        favorite: true,
        createdAt: '2026-12-31T09:00:00.000Z',
        updatedAt: '2026-12-31T09:00:00.000Z',
      },
    ];

    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      get: () => isOnline,
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/session' && method === 'GET') {
          return new Response(JSON.stringify({ authenticated: isAuthenticated }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url === '/api/auth/login' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body)) as { passcode?: string };
          if (parsed.passcode !== 'secret-2026') {
            return new Response(
              JSON.stringify({ authenticated: false, error: 'رمز الدخول غير صحيح' }),
              {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
              },
            );
          }
          isAuthenticated = true;
          return new Response(JSON.stringify({ authenticated: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url === '/api/sync' && method === 'GET') {
          return new Response(
            JSON.stringify({
              fawaid: cloudFawaid,
              syncedAt: '2026-12-31T12:00:00.000Z',
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                ETag: '"cloud-etag-1"',
              },
            },
          );
        }

        if (url === '/api/fawaid' && method === 'POST') {
          const body = JSON.parse(String(init?.body));
          pushedCreates.push(body);
          return new Response(
            JSON.stringify({ faida: body, etag: '"cloud-etag-2"' }),
            {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            },
          );
        }

        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

    try {
      await renderLoadedApp();

      // Open SyncSheet from Header sync button
      const syncTrigger = await screen.findByRole('button', {
        name: /المزامنة والحساب/,
      });
      await user.click(syncTrigger);

      const syncDialog = screen.getByRole('dialog', { name: 'المزامنة والحساب' });
      const passcodeInput = within(syncDialog).getByLabelText('رمز الدخول');
      expect(passcodeInput).toHaveClass('text-base');

      // Wrong passcode -> clear Arabic error
      await user.type(passcodeInput, 'wrong-code');
      await user.click(
        within(syncDialog).getByRole('button', { name: 'تسجيل الدخول والمزامنة' }),
      );
      expect(await within(syncDialog).findByRole('alert')).toHaveTextContent(
        'رمز الدخول غير صحيح',
      );

      // Correct passcode -> signs in and pulls cloud data without uploading demo mocks
      await user.clear(passcodeInput);
      await user.type(passcodeInput, 'secret-2026');
      await user.click(
        within(syncDialog).getByRole('button', { name: 'تسجيل الدخول والمزامنة' }),
      );

      expect(await within(syncDialog).findByText('متصل بمزامنة GitHub')).toBeInTheDocument();
      expect(pushedCreates).toHaveLength(0);

      await user.click(within(syncDialog).getByRole('button', { name: 'إغلاق' }));

      // Cloud faida replaced starter mocks
      const recentSection = screen.getByRole('region', { name: 'أُضيف حديثاً' });
      expect(
        await within(recentSection).findByText('فائدة سحابية من GitHub'),
      ).toBeInTheDocument();
      expect(
        screen.queryByText('ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ'),
      ).not.toBeInTheDocument();

      // Go offline and create a new faida -> saved locally and queued in outbox
      isOnline = false;
      window.dispatchEvent(new Event('offline'));

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const addDialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });
      await user.type(
        within(addDialog).getByLabelText(/عنوان الفائدة/),
        'فائدة أُضيفت بلا إنترنت',
      );
      await user.type(
        within(addDialog).getByLabelText(/نص الفائدة/),
        'تُحفظ محلياً ثم تُرفع فور عودة الاتصال.',
      );
      await user.click(within(addDialog).getByRole('button', { name: 'حفظ الفائدة' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      expect(
        await within(screen.getByRole('region', { name: 'أُضيف حديثاً' })).findByText(
          'فائدة أُضيفت بلا إنترنت',
        ),
      ).toBeInTheDocument();
      expect(pushedCreates).toHaveLength(0);

      // Header sync button reflects 1 pending item
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /تغيير واحد بانتظار الرفع/ }),
        ).toBeInTheDocument();
      });

      // Return online -> outbox automatically flushes to POST /api/fawaid
      isOnline = true;
      window.dispatchEvent(new Event('online'));

      await waitFor(() => {
        expect(pushedCreates).toHaveLength(1);
      });
      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /متزامن مع السحابة/ }),
        ).toBeInTheDocument();
      });
    } finally {
      fetchSpy.mockRestore();
      Object.defineProperty(window.navigator, 'onLine', {
        configurable: true,
        get: () => true,
      });
    }
  });

  it('shows sign-in guidance on AI tab when unauthenticated and opens SyncSheet cleanly', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        if (String(input) === '/api/auth/session') {
          return new Response(JSON.stringify({ authenticated: false }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

    try {
      await renderLoadedApp();

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const addDialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });
      await user.click(within(addDialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }));

      expect(
        within(addDialog).getByText(
          /يلزم تسجيل الدخول عبر «المزامنة والحساب» لاستخدام الاستخراج بالذكاء الاصطناعي/,
        ),
      ).toBeInTheDocument();

      await user.click(
        within(addDialog).getByRole('button', { name: 'فتح المزامنة والحساب' }),
      );
      expect(
        screen.getByRole('dialog', { name: 'المزامنة والحساب' }),
      ).toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('extracts 1 draft from text via AI, lets user edit in review form, saves to IndexedDB and syncs to cloud', async () => {
    const user = userEvent.setup();
    const pushedCreates: Array<Record<string, unknown>> = [];
    const extractBodies: Array<Record<string, unknown>> = [];

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/session' && method === 'GET') {
          return new Response(JSON.stringify({ authenticated: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url === '/api/sync' && method === 'GET') {
          return new Response(
            JSON.stringify({
              fawaid: [
                {
                  id: 'f_20261231_base1',
                  title: 'فائدة سحابية أصلية',
                  content: 'نص محفوظ مسبقاً.',
                  category: 'نحو',
                  tags: ['نحو'],
                  favorite: false,
                  createdAt: '2026-12-30T08:00:00.000Z',
                  updatedAt: '2026-12-30T08:00:00.000Z',
                },
              ],
              syncedAt: '2026-12-31T09:00:00.000Z',
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                ETag: '"etag-init-1"',
              },
            },
          );
        }

        if (url === '/api/extract' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
          extractBodies.push(parsed);
          return new Response(
            JSON.stringify({
              drafts: [
                {
                  title: 'ضابِطُ البَدَلِ في النَّحوِ',
                  content: 'البَدَلُ التَّابعُ المقصودُ بالحكمِ بلا واسطةٍ.',
                  category: 'نحو',
                  book: 'متممة الآجرومية',
                  author: 'شمس الدين الحطّاب',
                  tags: ['النحو', 'التوابع'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url === '/api/fawaid' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
          pushedCreates.push(parsed);
          return new Response(
            JSON.stringify({ faida: parsed, etag: '"etag-after-ai-1"' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

    try {
      await renderLoadedApp();
      await within(screen.getByRole('region', { name: 'أُضيف حديثاً' })).findByText(
        'فائدة سحابية أصلية',
      );

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const dialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });

      await user.click(within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }));
      await user.click(within(dialog).getByRole('button', { name: 'نص أو ملخص' }));

      const textArea = within(dialog).getByLabelText('النص أو الملخص');
      expect(textArea).toHaveClass('text-base');
      await user.type(textArea, 'البدل التابع المقصود بالحكم بلا واسطة.');

      await user.click(within(dialog).getByRole('button', { name: 'استخراج الفوائد' }));

      expect(
        await within(dialog).findByText('تم الاستخراج — راجع البيانات قبل الحفظ'),
      ).toBeInTheDocument();
      expect(extractBodies[0]?.mode).toBe('text');

      const titleField = within(dialog).getByLabelText(/عنوان الفائدة/);
      expect(titleField).toHaveValue('ضابِطُ البَدَلِ في النَّحوِ');
      await user.clear(titleField);
      await user.type(titleField, 'ضابِطُ البَدَلِ (مُراجَع)');

      await user.click(within(dialog).getByRole('button', { name: 'حفظ الفائدة' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      const recentSection = screen.getByRole('region', { name: 'أُضيف حديثاً' });
      expect(
        await within(recentSection).findByText('ضابِطُ البَدَلِ (مُراجَع)'),
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(pushedCreates).toHaveLength(1);
      });
      expect(pushedCreates[0]?.title).toBe('ضابِطُ البَدَلِ (مُراجَع)');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('extracts 2 drafts via AI, unchecks one, and saves only the selected draft to IndexedDB and outbox', async () => {
    const user = userEvent.setup();
    const pushedCreates: Array<Record<string, unknown>> = [];

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/session' && method === 'GET') {
          return new Response(JSON.stringify({ authenticated: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url === '/api/sync' && method === 'GET') {
          return new Response(
            JSON.stringify({
              fawaid: [
                {
                  id: 'f_20261231_base2',
                  title: 'فائدة أولية',
                  content: 'نص أولي.',
                  category: 'فقه',
                  tags: ['فقه'],
                  favorite: false,
                  createdAt: '2026-12-30T08:00:00.000Z',
                  updatedAt: '2026-12-30T08:00:00.000Z',
                },
              ],
              syncedAt: '2026-12-31T09:00:00.000Z',
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                ETag: '"etag-init-2"',
              },
            },
          );
        }

        if (url === '/api/extract' && method === 'POST') {
          return new Response(
            JSON.stringify({
              drafts: [
                {
                  title: 'الفائدة الأولى المختارة',
                  content: 'نَصُّ الفائدةِ الأولى المَشكولِ.',
                  category: 'فقه',
                  book: 'زاد المستقنع',
                  tags: ['فقه'],
                },
                {
                  title: 'الفائدة الثانية المستبعدة',
                  content: 'نَصُّ الفائدةِ الثَّانيةِ.',
                  category: 'لغة',
                  tags: ['لغة'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url === '/api/fawaid' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
          pushedCreates.push(parsed);
          return new Response(
            JSON.stringify({ faida: parsed, etag: '"etag-after-multi"' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

    try {
      await renderLoadedApp();
      await within(screen.getByRole('region', { name: 'أُضيف حديثاً' })).findByText(
        'فائدة أولية',
      );

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const dialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });

      await user.click(within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }));
      await user.click(within(dialog).getByRole('button', { name: 'نص أو ملخص' }));
      await user.type(
        within(dialog).getByLabelText('النص أو الملخص'),
        'ملخص فيه فائدتان مستقلتان.',
      );

      // Expand optional source hint section and verify input sizing
      await user.click(
        within(dialog).getByRole('button', { name: /بيانات المصدر/ }),
      );
      const hintBook = within(dialog).getByLabelText('الكتاب');
      expect(hintBook).toHaveClass('text-base');
      await user.type(hintBook, 'زاد المستقنع');

      await user.click(within(dialog).getByRole('button', { name: 'استخراج الفوائد' }));

      expect(
        await within(dialog).findByText('الفائدة الأولى المختارة'),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText('الفائدة الثانية المستبعدة'),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: 'حفظ المحدد (٢)' }),
      ).toBeInTheDocument();

      // Uncheck the second draft
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'تحديد الفائدة: الفائدة الثانية المستبعدة',
        }),
      );
      const saveSelectedBtn = within(dialog).getByRole('button', {
        name: 'حفظ المحدد (١)',
      });
      await user.click(saveSelectedBtn);

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      const recentSection = screen.getByRole('region', { name: 'أُضيف حديثاً' });
      expect(
        await within(recentSection).findByText('الفائدة الأولى المختارة'),
      ).toBeInTheDocument();
      expect(
        screen.queryByText('الفائدة الثانية المستبعدة'),
      ).not.toBeInTheDocument();

      await waitFor(() => {
        expect(pushedCreates).toHaveLength(1);
      });
      expect(pushedCreates[0]?.title).toBe('الفائدة الأولى المختارة');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('handles 503 without login CTA and resets expired session on 401 while preserving outbox', async () => {
    const user = userEvent.setup();
    let sessionAuthenticated = true;
    let extractCallCount = 0;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/session' && method === 'GET') {
          return new Response(
            JSON.stringify({ authenticated: sessionAuthenticated }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url === '/api/sync' && method === 'GET') {
          return new Response(
            JSON.stringify({
              fawaid: [
                {
                  id: 'f_20261231_auth01',
                  title: 'فائدة سحابية للتحقق',
                  content: 'نص محفوظ.',
                  category: 'نحو',
                  tags: ['نحو'],
                  favorite: false,
                  createdAt: '2026-12-30T08:00:00.000Z',
                  updatedAt: '2026-12-30T08:00:00.000Z',
                },
              ],
              syncedAt: '2026-12-31T09:00:00.000Z',
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                ETag: '"etag-auth-1"',
              },
            },
          );
        }

        if (url === '/api/extract' && method === 'POST') {
          extractCallCount += 1;
          if (extractCallCount === 1) {
            return new Response(
              JSON.stringify({
                error: 'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
              }),
              { status: 503, headers: { 'Content-Type': 'application/json' } },
            );
          }

          sessionAuthenticated = false;
          return new Response(
            JSON.stringify({
              error: 'انتهت الجلسة أو يلزم تسجيل الدخول أولاً',
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

    try {
      await renderLoadedApp();
      await within(screen.getByRole('region', { name: 'أُضيف حديثاً' })).findByText(
        'فائدة سحابية للتحقق',
      );

      // Seed a pending outbox entry to verify 401 does NOT wipe queued offline changes
      await enqueueOutboxOperation(
        'create',
        'f_20261231_queued',
        {
          id: 'f_20261231_queued',
          title: 'فائدة في قائمة الانتظار',
          content: 'نص منتظر للرفع.',
          category: 'فقه',
          tags: ['فقه'],
          favorite: false,
          createdAt: '2026-12-31T10:00:00.000Z',
          updatedAt: '2026-12-31T10:00:00.000Z',
        },
        db,
      );
      expect(await db.outbox.count()).toBe(1);

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const addDialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });

      await user.click(within(addDialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }));
      await user.click(within(addDialog).getByRole('button', { name: 'نص أو ملخص' }));
      await user.type(within(addDialog).getByLabelText('النص أو الملخص'), 'نص للاختبار.');

      // 1. 503 missing GEMINI_API_KEY shows server config error WITHOUT login/sync CTA
      await user.click(within(addDialog).getByRole('button', { name: 'استخراج الفوائد' }));
      expect(
        await within(addDialog).findByText(
          'خدمة الاستخراج بالذكاء الاصطناعي غير مفعّلة على الخادم',
        ),
      ).toBeInTheDocument();
      expect(
        within(addDialog).queryByRole('button', { name: 'فتح المزامنة والحساب' }),
      ).not.toBeInTheDocument();

      // 2. 401 expired session transitions useSync to unauthenticated without clearing outbox
      await user.click(within(addDialog).getByRole('button', { name: 'استخراج الفوائد' }));
      expect(
        await within(addDialog).findByText('انتهت الجلسة أو يلزم تسجيل الدخول أولاً'),
      ).toBeInTheDocument();

      const openSyncBtn = within(addDialog).getByRole('button', {
        name: 'فتح المزامنة والحساب',
      });
      await user.click(openSyncBtn);

      const syncDialog = await screen.findByRole('dialog', { name: 'المزامنة والحساب' });
      expect(within(syncDialog).getByLabelText('رمز الدخول')).toBeInTheDocument();
      expect(await db.outbox.count()).toBe(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('edits one draft out of 3 without losing the others and saves 2+ drafts in one batch to IndexedDB and outbox', async () => {
    const user = userEvent.setup();
    const pushedCreates: Array<Record<string, unknown>> = [];

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url === '/api/auth/session' && method === 'GET') {
          return new Response(JSON.stringify({ authenticated: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        if (url === '/api/sync' && method === 'GET') {
          return new Response(
            JSON.stringify({
              fawaid: [
                {
                  id: 'f_20261231_base3',
                  title: 'فائدة سابقة',
                  content: 'نص سابق.',
                  category: 'حديث',
                  tags: ['حديث'],
                  favorite: false,
                  createdAt: '2026-12-30T08:00:00.000Z',
                  updatedAt: '2026-12-30T08:00:00.000Z',
                },
              ],
              syncedAt: '2026-12-31T09:00:00.000Z',
            }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json',
                ETag: '"etag-init-3"',
              },
            },
          );
        }

        if (url === '/api/extract' && method === 'POST') {
          return new Response(
            JSON.stringify({
              drafts: [
                {
                  title: 'المسودة الأولى',
                  content: 'نص المسودة الأولى المشكول.',
                  category: 'نحو',
                  tags: ['نحو'],
                },
                {
                  title: 'المسودة الثانية',
                  content: 'نص المسودة الثانية المشكول.',
                  category: 'فقه',
                  tags: ['فقه'],
                },
                {
                  title: 'المسودة الثالثة',
                  content: 'نص المسودة الثالثة المشكول.',
                  category: 'لغة',
                  tags: ['لغة'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        if (url === '/api/fawaid' && method === 'POST') {
          const parsed = JSON.parse(String(init?.body)) as Record<string, unknown>;
          pushedCreates.push(parsed);
          return new Response(
            JSON.stringify({ faida: parsed, etag: `"etag-batch-${pushedCreates.length}"` }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        return new Response(JSON.stringify({ error: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      });

    try {
      await renderLoadedApp();
      await within(screen.getByRole('region', { name: 'أُضيف حديثاً' })).findByText(
        'فائدة سابقة',
      );

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const dialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });

      await user.click(within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }));
      await user.click(within(dialog).getByRole('button', { name: 'نص أو ملخص' }));
      await user.type(
        within(dialog).getByLabelText('النص أو الملخص'),
        'ملخص فيه ثلاث فوائد علمية.',
      );
      await user.click(within(dialog).getByRole('button', { name: 'استخراج الفوائد' }));

      expect(await within(dialog).findByText('المسودة الأولى')).toBeInTheDocument();
      expect(within(dialog).getByText('المسودة الثانية')).toBeInTheDocument();
      expect(within(dialog).getByText('المسودة الثالثة')).toBeInTheDocument();
      expect(
        within(dialog).getByRole('button', { name: 'حفظ المحدد (٣)' }),
      ).toBeInTheDocument();

      // Edit draft #1 and verify mode tabs are locked while editing
      await user.click(
        within(dialog).getByRole('button', { name: 'تعديل المسودة: المسودة الأولى' }),
      );
      expect(within(dialog).getByRole('tab', { name: 'يدوياً' })).toBeDisabled();
      expect(
        within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }),
      ).toBeDisabled();

      const titleField = within(dialog).getByLabelText(/عنوان الفائدة/);
      await user.clear(titleField);
      await user.type(titleField, 'المسودة الأولى (معدّلة)');
      await user.click(within(dialog).getByRole('button', { name: 'اعتماد التعديل' }));

      // Return to list: edited draft updated and drafts #2 & #3 preserved
      expect(
        await within(dialog).findByText('المسودة الأولى (معدّلة)'),
      ).toBeInTheDocument();
      expect(within(dialog).getByText('المسودة الثانية')).toBeInTheDocument();
      expect(within(dialog).getByText('المسودة الثالثة')).toBeInTheDocument();

      // Uncheck draft #3 and save the 2 remaining drafts in one batch
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'تحديد الفائدة: المسودة الثالثة',
        }),
      );
      await user.click(within(dialog).getByRole('button', { name: 'حفظ المحدد (٢)' }));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      const recentSection = screen.getByRole('region', { name: 'أُضيف حديثاً' });
      expect(
        await within(recentSection).findByText('المسودة الأولى (معدّلة)'),
      ).toBeInTheDocument();
      expect(within(recentSection).getByText('المسودة الثانية')).toBeInTheDocument();
      expect(screen.queryByText('المسودة الثالثة')).not.toBeInTheDocument();

      await waitFor(() => {
        expect(pushedCreates).toHaveLength(2);
      });
      expect(pushedCreates.map((item) => item.title)).toEqual([
        'المسودة الأولى (معدّلة)',
        'المسودة الثانية',
      ]);
      await waitFor(async () => {
        expect(await db.outbox.count()).toBe(0);
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('manages photo preview URL.createObjectURL/revokeObjectURL on select, replace, remove, and close during compression', async () => {
    const user = userEvent.setup();
    let urlCounter = 0;
    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];

    const createObjectURL = vi.fn(() => {
      urlCounter += 1;
      const url = `blob:kunnasha-test-${urlCounter}`;
      createdUrls.push(url);
      return url;
    });
    const revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });

    let deferImageLoad = false;
    const deferred: { release: (() => void) | null } = { release: null };

    class ControllableMockImage {
      naturalWidth = 1200;
      naturalHeight = 900;
      width = 1200;
      height = 900;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        if (deferImageLoad) {
          deferred.release = () => {
            this.onload?.();
          };
        } else {
          queueMicrotask(() => {
            this.onload?.();
          });
        }
      }
    }

    vi.stubGlobal('Image', ControllableMockImage);

    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: string) => {
        if (tagName.toLowerCase() !== 'canvas') {
          return originalCreateElement(tagName);
        }
        const ctx = {
          fillStyle: '',
          fillRect: vi.fn(),
          drawImage: vi.fn(),
        };
        const fakeCanvas = {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ctx),
          toDataURL: vi.fn(() => 'data:image/jpeg;base64,QUJDRA=='),
        };
        return fakeCanvas as unknown as HTMLCanvasElement;
      });

    try {
      await renderLoadedApp();

      await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));
      const dialog = screen.getByRole('dialog', { name: 'إضافة فائدة جديدة' });
      await user.click(within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' }));

      const fileInput = dialog.querySelector<HTMLInputElement>('#ai-image-file-input');
      expect(fileInput).not.toBeNull();

      // 1. Select first photo -> creates compression URL (revoked) + preview URL
      const photo1 = new File(['photo-1'], 'page1.jpg', { type: 'image/jpeg' });
      await user.upload(fileInput!, photo1);
      const previewImg1 = await within(dialog).findByAltText('معاينة صورة الصفحة المختارة');
      const firstPreviewUrl = previewImg1.getAttribute('src');
      expect(firstPreviewUrl).toBeTruthy();

      // 2. Replace with second photo -> revokes first preview URL
      const photo2 = new File(['photo-2'], 'page2.jpg', { type: 'image/jpeg' });
      await user.upload(fileInput!, photo2);
      await waitFor(() => {
        expect(revokedUrls).toContain(firstPreviewUrl);
      });
      const secondPreviewUrl = within(dialog)
        .getByAltText('معاينة صورة الصفحة المختارة')
        .getAttribute('src');
      expect(secondPreviewUrl).toBeTruthy();
      expect(secondPreviewUrl).not.toBe(firstPreviewUrl);

      // 3. Remove photo -> revokes second preview URL
      await user.click(within(dialog).getByRole('button', { name: 'إزالة الصورة' }));
      expect(revokedUrls).toContain(secondPreviewUrl);
      expect(
        within(dialog).queryByAltText('معاينة صورة الصفحة المختارة'),
      ).not.toBeInTheDocument();

      // 4. Start compressing a third photo, close dialog mid-compression, then finish compression
      deferImageLoad = true;
      const photo3 = new File(['photo-3'], 'page3.jpg', { type: 'image/jpeg' });
      const uploadPromise = user.upload(fileInput!, photo3);

      await waitFor(() => {
        expect(deferred.release).not.toBeNull();
      });
      expect(within(dialog).getByRole('tab', { name: 'يدوياً' })).toBeDisabled();

      const urlsBeforeClose = createdUrls.length;
      await user.click(within(dialog).getByRole('button', { name: 'إغلاق' }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });

      // Now finish the deferred image load after dialog unmounted
      deferred.release?.();
      await uploadPromise;
      await new Promise((resolve) => setTimeout(resolve, 20));

      // No new preview URL may be created after unmount, and every created URL must be revoked
      expect(createdUrls).toHaveLength(urlsBeforeClose);
      expect(new Set(revokedUrls)).toEqual(new Set(createdUrls));
    } finally {
      createElementSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('opens ExportFaidaSheet from FaidaDetailSheet, switches PNG styles, exports Markdown/Anki, copies text, and triggers PDF print', async () => {
    const user = userEvent.setup();
    let urlCounter = 0;
    const blobByUrl = new Map<string, Blob>();
    const revokedUrls: string[] = [];
    const downloadedFiles: Array<{ filename: string; blob: Blob }> = [];

    const createObjectURL = vi.fn((blob: Blob) => {
      urlCounter += 1;
      const url = `blob:export-single-${urlCounter}`;
      blobByUrl.set(url, blob);
      return url;
    });
    const revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });

    const clipboardWrite = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWrite },
    });

    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      configurable: true,
      writable: true,
      value: printSpy,
    });

    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        const blob = blobByUrl.get(this.href);
        if (blob) {
          downloadedFiles.push({ filename: this.download, blob });
        }
      });

    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: string) => {
        if (tagName.toLowerCase() !== 'canvas') {
          return originalCreateElement(tagName);
        }
        const ctx = {
          font: '',
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          lineCap: 'butt',
          direction: 'ltr',
          textAlign: 'start',
          textBaseline: 'alphabetic',
          measureText: vi.fn((text: string) => ({ width: text.length * 16 })),
          fillRect: vi.fn(),
          fillText: vi.fn(),
          beginPath: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          arcTo: vi.fn(),
          closePath: vi.fn(),
          fill: vi.fn(),
          stroke: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
        };
        return {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ctx),
          toBlob: vi.fn((cb: BlobCallback) =>
            cb(new Blob(['png-card-data'], { type: 'image/png' })),
          ),
        } as unknown as HTMLCanvasElement;
      });

    try {
      await renderLoadedApp();

      // Open vocalized faida from Home
      await user.click(
        screen.getByRole('button', {
          name: /ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ/,
        }),
      );
      const detailDialog = screen.getByRole('dialog');

      // Open ExportFaidaSheet via مشاركة / تصدير
      await user.click(
        within(detailDialog).getByRole('button', { name: 'مشاركة / تصدير' }),
      );
      const exportDialog = screen.getByRole('dialog', {
        name: 'مشاركة وتصدير الفائدة',
      });

      // Live PNG preview renders
      const previewImg = await within(exportDialog).findByAltText(
        /معاينة بطاقة: ضابِطُ الإعرابِ التقديريِّ/,
      );
      const firstPreviewUrl = previewImg.getAttribute('src');
      expect(firstPreviewUrl).toMatch(/^blob:export-single-/);

      // Switch style from ورقي كلاسيكي -> ليلي هادئ -> أخضر تراثي and verify URL cleanup
      await user.click(within(exportDialog).getByRole('button', { name: 'ليلي هادئ' }));
      await waitFor(() => {
        expect(revokedUrls).toContain(firstPreviewUrl);
      });
      const secondPreviewUrl = previewImg.getAttribute('src');
      expect(secondPreviewUrl).not.toBe(firstPreviewUrl);

      await user.click(within(exportDialog).getByRole('button', { name: 'أخضر تراثي' }));
      await waitFor(() => {
        expect(revokedUrls).toContain(secondPreviewUrl);
      });

      // Toggle include comment switch
      const commentSwitch = within(exportDialog).getByRole('switch');
      expect(commentSwitch).toHaveAttribute('aria-checked', 'true');
      await user.click(commentSwitch);
      expect(commentSwitch).toHaveAttribute('aria-checked', 'false');

      // Save PNG, export Markdown, copy text, export Anki TSV
      await user.click(within(exportDialog).getByRole('button', { name: 'حفظ الصورة' }));
      expect(downloadedFiles.some((f) => f.filename.endsWith('.png'))).toBe(true);

      await user.click(
        within(exportDialog).getByRole('button', { name: /تصدير Markdown/ }),
      );
      const mdDownload = downloadedFiles.find((f) => f.filename.endsWith('.md'));
      expect(mdDownload).toBeDefined();
      expect(await mdDownload!.blob.text()).toContain('category: "نحو"');

      await user.click(within(exportDialog).getByRole('button', { name: 'نسخ النص' }));
      expect(clipboardWrite).toHaveBeenCalledWith(
        expect.stringContaining('ضابِطُ الإعرابِ التقديريِّ'),
      );
      expect(within(exportDialog).getByRole('button', { name: 'تم النسخ' })).toBeInTheDocument();

      await user.click(
        within(exportDialog).getByRole('button', { name: /تصدير بطاقة Anki/ }),
      );
      const tsvDownload = downloadedFiles.find((f) => f.filename.endsWith('.tsv'));
      expect(tsvDownload).toBeDefined();
      expect(await tsvDownload!.blob.text()).toContain('ضابِطُ الإعرابِ التقديريِّ');

      // Trigger Print / PDF and confirm PrintView renders and cleans up after afterprint
      await user.click(
        within(exportDialog).getByRole('button', { name: /طباعة \/ حفظ PDF/ }),
      );
      expect(screen.getByRole('region', { name: 'نسخة الطباعة' })).toBeInTheDocument();
      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(1);
      });
      window.dispatchEvent(new Event('afterprint'));
      await waitFor(() => {
        expect(
          screen.queryByRole('region', { name: 'نسخة الطباعة' }),
        ).not.toBeInTheDocument();
      });

      // Closing ExportFaidaSheet revokes the active preview URL
      const latestPreviewUrl = previewImg.getAttribute('src');
      await user.click(within(exportDialog).getByRole('button', { name: 'إغلاق' }));
      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'مشاركة وتصدير الفائدة' }),
        ).not.toBeInTheDocument();
      });
      expect(revokedUrls).toContain(latestPreviewUrl);
    } finally {
      createElementSpy.mockRestore();
      anchorClickSpy.mockRestore();
    }
  });

  it('supports bulk export from filtered LibraryScreen and from an open book in BooksScreen', async () => {
    const user = userEvent.setup();
    let urlCounter = 0;
    const blobByUrl = new Map<string, Blob>();
    const downloadedFiles: Array<{ filename: string; blob: Blob }> = [];

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn((blob: Blob) => {
        urlCounter += 1;
        const url = `blob:export-bulk-${urlCounter}`;
        blobByUrl.set(url, blob);
        return url;
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });

    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      configurable: true,
      writable: true,
      value: printSpy,
    });

    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        const blob = blobByUrl.get(this.href);
        if (blob) {
          downloadedFiles.push({ filename: this.download, blob });
        }
      });

    try {
      await renderLoadedApp();

      // 1. Navigate to المكتبة and filter by قسم فقه (1 faida)
      const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
      await user.click(within(nav).getByRole('button', { name: 'المكتبة' }));

      const categoryGroup = screen.getByRole('group', { name: 'تصفية حسب القسم' });
      await user.click(within(categoryGroup).getByRole('button', { name: 'فقه' }));

      await user.click(screen.getByRole('button', { name: 'تصدير الفوائد المعروضة' }));
      const libBulkDialog = screen.getByRole('dialog', { name: 'تصدير الفوائد' });
      expect(within(libBulkDialog).getByText('المكتبة · قسم فقه')).toBeInTheDocument();
      expect(within(libBulkDialog).getByText('فائدة واحدة')).toBeInTheDocument();

      // Export filtered ZIP and verify it contains only the 1 فقه faida
      await user.click(
        within(libBulkDialog).getByRole('button', { name: /أرشيف Obsidian \(ZIP\)/ }),
      );
      const libZip = downloadedFiles.find((f) => f.filename.endsWith('.zip'));
      expect(libZip).toBeDefined();
      const libEntries = unzipSync(new Uint8Array(await libZip!.blob.arrayBuffer()));
      const libIndex = JSON.parse(strFromU8(libEntries['index.json']!)) as Faida[];
      expect(libIndex).toHaveLength(1);
      expect(libIndex[0]?.category).toBe('فقه');

      // Export filtered Anki TSV
      await user.click(
        within(libBulkDialog).getByRole('button', { name: /رزمة بطاقات Anki/ }),
      );
      expect(downloadedFiles.some((f) => f.filename.endsWith('.tsv'))).toBe(true);

      await user.click(within(libBulkDialog).getByRole('button', { name: 'إغلاق' }));
      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'تصدير الفوائد' }),
        ).not.toBeInTheDocument();
      });

      // 2. Navigate to الكتب -> open جامع العلوم والحكم (2 fawaid) -> bulk export
      await user.click(within(nav).getByRole('button', { name: 'الكتب' }));
      await user.click(screen.getByRole('button', { name: /جامع العلوم والحكم/ }));

      await user.click(
        screen.getByRole('button', { name: 'تصدير فوائد جامع العلوم والحكم' }),
      );
      const bookBulkDialog = screen.getByRole('dialog', { name: 'تصدير الفوائد' });
      expect(within(bookBulkDialog).getByText('جامع العلوم والحكم')).toBeInTheDocument();
      expect(within(bookBulkDialog).getByText('فائدتان')).toBeInTheDocument();

      await user.click(
        within(bookBulkDialog).getByRole('button', { name: /أرشيف Obsidian \(ZIP\)/ }),
      );
      const bookZip = downloadedFiles[downloadedFiles.length - 1];
      expect(bookZip?.filename).toContain('جامع العلوم والحكم');
      const bookEntries = unzipSync(new Uint8Array(await bookZip!.blob.arrayBuffer()));
      const bookIndex = JSON.parse(strFromU8(bookEntries['index.json']!)) as Faida[];
      expect(bookIndex).toHaveLength(2);
      expect(bookIndex.every((item) => item.book === 'جامع العلوم والحكم')).toBe(true);

      // Print book collection — verify author subtitle is shown without duplicating brand name
      await user.click(
        within(bookBulkDialog).getByRole('button', { name: /طباعة \/ حفظ PDF/ }),
      );
      const printSection = screen.getByRole('region', { name: 'نسخة الطباعة' });
      expect(within(printSection).getByText(/ابن رجب الحنبلي · فائدتان/)).toBeInTheDocument();
      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(1);
      });
      window.dispatchEvent(new Event('afterprint'));
      await waitFor(() => {
        expect(
          screen.queryByRole('region', { name: 'نسخة الطباعة' }),
        ).not.toBeInTheDocument();
      });
    } finally {
      anchorClickSpy.mockRestore();
    }
  });

  it('clears stale PNG blob/URL and disables Save PNG when a style switch fails to render', async () => {
    const user = userEvent.setup();
    let urlCounter = 0;
    const revokedUrls: string[] = [];
    let shouldFailNextBlob = false;

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => {
        urlCounter += 1;
        return `blob:export-err-${urlCounter}`;
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn((url: string) => {
        revokedUrls.push(url);
      }),
    });

    const originalCreateElement = document.createElement.bind(document);
    const createElementSpy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: string) => {
        if (tagName.toLowerCase() !== 'canvas') {
          return originalCreateElement(tagName);
        }
        const ctx = {
          font: '',
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          lineCap: 'butt',
          direction: 'ltr',
          textAlign: 'start',
          textBaseline: 'alphabetic',
          measureText: vi.fn((text: string) => ({ width: text.length * 16 })),
          fillRect: vi.fn(),
          fillText: vi.fn(),
          beginPath: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          arcTo: vi.fn(),
          closePath: vi.fn(),
          fill: vi.fn(),
          stroke: vi.fn(),
          save: vi.fn(),
          restore: vi.fn(),
        };
        return {
          width: 0,
          height: 0,
          getContext: vi.fn(() => ctx),
          toBlob: vi.fn((cb: BlobCallback) => {
            cb(shouldFailNextBlob ? null : new Blob(['png-ok'], { type: 'image/png' }));
          }),
        } as unknown as HTMLCanvasElement;
      });

    try {
      await renderLoadedApp();

      await user.click(
        screen.getByRole('button', {
          name: /ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ/,
        }),
      );
      await user.click(screen.getByRole('button', { name: 'مشاركة / تصدير' }));

      const exportDialog = screen.getByRole('dialog', { name: 'مشاركة وتصدير الفائدة' });
      const firstImg = await within(exportDialog).findByAltText(
        /معاينة بطاقة: ضابِطُ الإعرابِ التقديريِّ/,
      );
      const firstUrl = firstImg.getAttribute('src');
      expect(firstUrl).toBe('blob:export-err-1');
      expect(within(exportDialog).getByRole('button', { name: 'حفظ الصورة' })).toBeEnabled();

      // Cause next style render to fail -> old URL must be revoked, preview removed, and Save PNG disabled
      shouldFailNextBlob = true;
      await user.click(within(exportDialog).getByRole('button', { name: 'ليلي هادئ' }));

      expect(
        await within(exportDialog).findByText(/تعذّر تحويل البطاقة إلى صورة PNG/),
      ).toBeInTheDocument();
      expect(revokedUrls).toContain(firstUrl);
      expect(
        within(exportDialog).queryByAltText(/معاينة بطاقة:/),
      ).not.toBeInTheDocument();
      expect(within(exportDialog).getByRole('button', { name: 'حفظ الصورة' })).toBeDisabled();
    } finally {
      createElementSpy.mockRestore();
    }
  });

  it('applies print:hidden only during active print jobs, waits for fonts.ready, and cleans up via matchMedia/focus without premature unmount', async () => {
    const user = userEvent.setup();
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', {
      configurable: true,
      writable: true,
      value: printSpy,
    });

    const mediaListeners = new Set<(event: MediaQueryListEvent) => void>();
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(
          (eventName: string, cb: (event: MediaQueryListEvent) => void) => {
            if (query === 'print' && eventName === 'change') {
              mediaListeners.add(cb);
            }
          },
        ),
        removeEventListener: vi.fn(
          (eventName: string, cb: (event: MediaQueryListEvent) => void) => {
            if (query === 'print' && eventName === 'change') {
              mediaListeners.delete(cb);
            }
          },
        ),
        dispatchEvent: vi.fn(),
      })),
    });

    const fontsDeferred: { resolve: (() => void) | null } = { resolve: null };
    const fontsReadyPromise = new Promise<void>((resolve) => {
      fontsDeferred.resolve = resolve;
    });
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: fontsReadyPromise },
    });

    try {
      const { container } = await renderLoadedApp();

      // Without an active print job, app shell must NOT have print:hidden (manual Ctrl+P stays usable)
      const appShell = container.firstElementChild;
      expect(appShell).not.toHaveClass('print:hidden');

      // Open Library -> BulkExportSheet -> Print
      const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
      await user.click(within(nav).getByRole('button', { name: 'المكتبة' }));
      await user.click(screen.getByRole('button', { name: 'تصدير الفوائد المعروضة' }));
      const bulkDialog = screen.getByRole('dialog', { name: 'تصدير الفوائد' });
      await user.click(
        within(bulkDialog).getByRole('button', { name: /طباعة \/ حفظ PDF/ }),
      );

      // App shell gets print:hidden and PrintView mounts, but window.print waits for document.fonts.ready
      expect(appShell).toHaveClass('print:hidden');
      expect(screen.getByRole('region', { name: 'نسخة الطباعة' })).toBeInTheDocument();
      expect(printSpy).not.toHaveBeenCalled();

      fontsDeferred.resolve?.();
      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(1);
      });

      // matchMedia('print') change to matches=false cleanly clears PrintView and restores appShell
      for (const listener of [...mediaListeners]) {
        listener({ matches: false, media: 'print' } as MediaQueryListEvent);
      }

      await waitFor(() => {
        expect(
          screen.queryByRole('region', { name: 'نسخة الطباعة' }),
        ).not.toBeInTheDocument();
      });
      expect(appShell).not.toHaveClass('print:hidden');

      // Trigger print a second time and verify focus fallback cleans up after returning focus
      await user.click(
        within(bulkDialog).getByRole('button', { name: /طباعة \/ حفظ PDF/ }),
      );
      await waitFor(() => {
        expect(printSpy).toHaveBeenCalledTimes(2);
      });
      window.dispatchEvent(new Event('focus'));
      await waitFor(
        () => {
          expect(
            screen.queryByRole('region', { name: 'نسخة الطباعة' }),
          ).not.toBeInTheDocument();
        },
        { timeout: 1_500 },
      );
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      });
      if (originalFonts) {
        Object.defineProperty(document, 'fonts', originalFonts);
      } else {
        delete (document as unknown as Record<string, unknown>).fonts;
      }
    }
  });
});
