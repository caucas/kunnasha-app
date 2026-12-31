import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { MOCK_FAWAID } from './data/mockFawaid';
import { THEME_STORAGE_KEY } from './hooks/useTheme';
import { CATEGORIES } from './types/faida';

const FIXED_TEST_DATE = new Date(2026, 11, 31, 10, 0, 0);

async function renderLoadedApp() {
  const result = render(<App referenceDate={FIXED_TEST_DATE} />);
  await screen.findByRole('heading', { name: 'فائدة اليوم' });
  return result;
}

describe('كُنّاشة الفوائد — Stage 2 App Integration', () => {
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

    // AI stub tab remains cleanly accessible
    const aiTab = within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' });
    const manualTab = within(dialog).getByRole('tab', { name: 'يدوياً' });
    expect(manualTab).toHaveAttribute('aria-selected', 'true');
    await user.click(aiTab);
    expect(aiTab).toHaveAttribute('aria-selected', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'استخراج بالذكاء الاصطناعي' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('قريباً');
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

  it('toggles light/dark theme and persists preference in localStorage', async () => {
    const user = userEvent.setup();
    const { unmount } = await renderLoadedApp();

    expect(document.documentElement.classList.contains('dark')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'التبديل إلى الوضع الداكن' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    unmount();
    document.documentElement.classList.remove('dark');

    await renderLoadedApp();
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'التبديل إلى الوضع الفاتح' }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });
});
