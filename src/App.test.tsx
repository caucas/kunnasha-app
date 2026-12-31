import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { MOCK_FAWAID } from './data/mockFawaid';
import { THEME_STORAGE_KEY } from './hooks/useTheme';
import { CATEGORIES } from './types/faida';

describe('كُنّاشة الفوائد — Stage 1 App', () => {
  it('renders Home screen and switches across all 3 navigation tabs (الرئيسية, المكتبة, الكتب)', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'كُنّاشة الفوائد' }),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('ابحث في الفوائد والكتب والوسوم...'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'فائدة اليوم' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'أُضيف حديثاً' })).toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
    const homeTab = within(nav).getByRole('button', { name: 'الرئيسية' });
    const libraryTab = within(nav).getByRole('button', { name: 'المكتبة' });
    const booksTab = within(nav).getByRole('button', { name: 'الكتب' });

    expect(homeTab).toHaveAttribute('aria-current', 'page');

    await user.click(libraryTab);
    expect(libraryTab).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'المكتبة' })).toBeInTheDocument();
    for (const category of CATEGORIES) {
      expect(
        within(screen.getByRole('group', { name: 'تصفية حسب القسم' })).getByRole(
          'button',
          { name: category },
        ),
      ).toBeInTheDocument();
    }

    await user.click(booksTab);
    expect(booksTab).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 2, name: 'الكتب' })).toBeInTheDocument();
    expect(screen.getByText('جامع العلوم والحكم')).toBeInTheDocument();
    expect(screen.getByText('فائدتان')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /جامع العلوم والحكم/ }));
    expect(screen.getByRole('button', { name: 'العودة إلى الكتب' })).toBeInTheDocument();
    expect(
      screen.getByText('مَعنيَا النِّيَّةِ عندَ الفُقهاءِ وأهلِ السُّلوكِ'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('عَلامةُ العِلمِ النَّافعِ وثمرتُهُ في طالبِ العِلمِ'),
    ).toBeInTheDocument();

    await user.click(homeTab);
    expect(homeTab).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'فائدة اليوم' })).toBeInTheDocument();
  });

  it('filters fawaid by category and favorites in المكتبة tab', async () => {
    const user = userEvent.setup();
    render(<App />);

    const nav = screen.getByRole('navigation', { name: 'التنقل الرئيسي' });
    await user.click(within(nav).getByRole('button', { name: 'المكتبة' }));

    const filterGroup = screen.getByRole('group', { name: 'تصفية حسب القسم' });
    const nahwButton = within(filterGroup).getByRole('button', { name: 'نحو' });
    await user.click(nahwButton);

    expect(nahwButton).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText('ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('الفرقُ بينَ الشَّرطِ والرُّكنِ والواجبِ في الصَّلاةِ'),
    ).not.toBeInTheDocument();

    const sarfButton = within(filterGroup).getByRole('button', { name: 'صرف' });
    await user.click(sarfButton);
    expect(screen.getByText('لا توجد فوائد في هذا القسم بعد')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'عرض جميع الفوائد' }));
    expect(within(filterGroup).getByRole('button', { name: 'الكل' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const favoritesButton = screen.getByRole('button', { name: /^المفضلة/ });
    await user.click(favoritesButton);
    expect(favoritesButton).toHaveAttribute('aria-pressed', 'true');

    const expectedFavoritesCount = MOCK_FAWAID.filter((item) => item.favorite).length;
    expect(screen.getAllByRole('article')).toHaveLength(expectedFavoritesCount);
  });

  it('filters home fawaid with substring search input', async () => {
    const user = userEvent.setup();
    render(<App />);

    const searchInput = screen.getByPlaceholderText('ابحث في الفوائد والكتب والوسوم...');
    await user.type(searchInput, 'زاد المستقنع');

    expect(screen.getByRole('heading', { name: 'نتائج البحث' })).toBeInTheDocument();
    expect(
      screen.getByText('الفرقُ بينَ الشَّرطِ والرُّكنِ والواجبِ في الصَّلاةِ'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'مسح البحث' }));
    expect(screen.getByRole('heading', { name: 'فائدة اليوم' })).toBeInTheDocument();
  });

  it('opens and closes FaidaDetailSheet from Daily Faida and list cards with metadata, comment, and stub notices', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'عرض كاملة' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إغلاق' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: /ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ/,
      }),
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    expect(
      within(dialog).getByRole('heading', { name: 'تعليقي' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('متممة الآجرومية')).toBeInTheDocument();
    expect(
      within(dialog).getByText('شمس الدين الحطّاب الرُّعَيني'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('#المقصور')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'تعديل' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('قريباً');

    await user.click(within(dialog).getByRole('button', { name: 'إغلاق' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');

    // Reopening the same faida should not retain the stale notice banner
    await user.click(
      screen.getByRole('button', {
        name: /ضابِطُ الإعرابِ التقديريِّ في الأسماءِ والأفعالِ/,
      }),
    );
    expect(
      within(screen.getByRole('dialog')).queryByRole('status'),
    ).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'إغلاق' }));
  });

  it('opens and closes AddFaidaSheet and switches between AI and Manual tabs', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'إضافة فائدة جديدة' }));

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'إضافة فائدة جديدة' }),
    ).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    const aiTab = within(dialog).getByRole('tab', { name: 'بالذكاء الاصطناعي' });
    const manualTab = within(dialog).getByRole('tab', { name: 'يدوياً' });

    expect(aiTab).toHaveAttribute('aria-selected', 'true');
    expect(manualTab).toHaveAttribute('aria-selected', 'false');
    expect(
      within(dialog).getByText('التقاط أو اختيار صورة صفحة من كتاب'),
    ).toBeInTheDocument();

    await user.click(manualTab);
    expect(manualTab).toHaveAttribute('aria-selected', 'true');
    expect(aiTab).toHaveAttribute('aria-selected', 'false');

    const titleInput = within(dialog).getByLabelText('العنوان');
    const contentInput = within(dialog).getByLabelText('نص الفائدة');
    const categorySelect = within(dialog).getByLabelText('القسم');
    expect(titleInput).toHaveClass('text-base');
    expect(contentInput).toHaveClass('text-base');
    expect(categorySelect).toHaveClass('text-base');

    await user.click(within(dialog).getByRole('button', { name: 'حفظ الفائدة' }));
    expect(within(dialog).getByRole('status')).toHaveTextContent('قريباً');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });

  it('toggles light/dark theme and persists preference to localStorage', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);

    expect(document.documentElement.classList.contains('dark')).toBe(false);

    const toDarkButton = screen.getByRole('button', {
      name: 'التبديل إلى الوضع الداكن',
    });
    await user.click(toDarkButton);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    // Verify re-mount preserves saved dark theme from localStorage
    unmount();
    document.documentElement.classList.remove('dark');

    render(<App />);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    const toLightButton = screen.getByRole('button', {
      name: 'التبديل إلى الوضع الفاتح',
    });
    await user.click(toLightButton);

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });
});
