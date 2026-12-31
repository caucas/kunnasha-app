import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Camera, PenLine, Sparkles, Star, X } from 'lucide-react';
import {
  normalizeTag,
  normalizeTags,
  type CreateFaidaInput,
} from '../db/database';
import type { FawaidSuggestions } from '../hooks/useFawaid';
import { useScrollLock } from '../hooks/useScrollLock';
import { CATEGORIES, type Category, type Faida } from '../types/faida';
import { normalizeArabic } from '../utils/arabicSearch';

type AddMode = 'manual' | 'ai';

interface AddFaidaSheetProps {
  isOpen: boolean;
  editingFaida?: Faida | null;
  suggestions: FawaidSuggestions;
  onSave: (input: CreateFaidaInput, editingId?: string) => Promise<void>;
  onClose: () => void;
}

interface AddFaidaDialogProps {
  editingFaida: Faida | null;
  suggestions: FawaidSuggestions;
  onSave: (input: CreateFaidaInput, editingId?: string) => Promise<void>;
  onClose: () => void;
}

interface ValidationErrors {
  title?: string;
  content?: string;
}

function splitTagDraft(raw: string): string[] {
  return raw
    .split(/[,،]+/)
    .map((part) => normalizeTag(part))
    .filter(Boolean);
}

function AddFaidaDialog({
  editingFaida,
  suggestions,
  onSave,
  onClose,
}: AddFaidaDialogProps) {
  useScrollLock(true);

  const isEditing = editingFaida !== null;
  const [mode, setMode] = useState<AddMode>('manual');

  const [title, setTitle] = useState(editingFaida?.title ?? '');
  const [content, setContent] = useState(editingFaida?.content ?? '');
  const [category, setCategory] = useState<Category>(editingFaida?.category ?? CATEGORIES[0]);
  const [book, setBook] = useState(editingFaida?.book ?? '');
  const [author, setAuthor] = useState(editingFaida?.author ?? '');
  const [sourceRef, setSourceRef] = useState(editingFaida?.sourceRef ?? '');
  const [tags, setTags] = useState<string[]>(editingFaida?.tags ?? []);
  const [tagInput, setTagInput] = useState('');
  const [comment, setComment] = useState(editingFaida?.comment ?? '');
  const [favorite, setFavorite] = useState(editingFaida?.favorite ?? false);

  const [showBookSuggestions, setShowBookSuggestions] = useState(false);
  const [showAuthorSuggestions, setShowAuthorSuggestions] = useState(false);

  const [errors, setErrors] = useState<ValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [aiStubNotice, setAiStubNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSaving, onClose]);

  const filteredBooks = useMemo(() => {
    const query = normalizeArabic(book.trim());
    return suggestions.books
      .filter((item) => {
        if (!query) {
          return true;
        }
        const normalized = normalizeArabic(item);
        return normalized.includes(query) && item !== book.trim();
      })
      .slice(0, 5);
  }, [book, suggestions.books]);

  const filteredAuthors = useMemo(() => {
    const query = normalizeArabic(author.trim());
    return suggestions.authors
      .filter((item) => {
        if (!query) {
          return true;
        }
        const normalized = normalizeArabic(item);
        return normalized.includes(query) && item !== author.trim();
      })
      .slice(0, 5);
  }, [author, suggestions.authors]);

  const filteredTagSuggestions = useMemo(() => {
    const query = normalizeArabic(normalizeTag(tagInput));
    return suggestions.tags
      .filter((existingTag) => {
        if (tags.includes(existingTag)) {
          return false;
        }
        if (!query) {
          return true;
        }
        return normalizeArabic(existingTag).includes(query);
      })
      .slice(0, 6);
  }, [suggestions.tags, tagInput, tags]);

  const findKnownAuthorForBook = (bookName: string): string | undefined => {
    const trimmed = bookName.trim();
    if (!trimmed) {
      return undefined;
    }
    if (suggestions.bookAuthors[trimmed]) {
      return suggestions.bookAuthors[trimmed];
    }
    const normalizedBook = normalizeArabic(trimmed);
    const matchedKey = suggestions.books.find(
      (candidate) => normalizeArabic(candidate) === normalizedBook,
    );
    return matchedKey ? suggestions.bookAuthors[matchedKey] : undefined;
  };

  const handleSelectBook = (selectedBook: string) => {
    setBook(selectedBook);
    setShowBookSuggestions(false);
    if (!author.trim()) {
      const matchedAuthor = suggestions.bookAuthors[selectedBook];
      if (matchedAuthor) {
        setAuthor(matchedAuthor);
      }
    }
  };

  const handleBookBlur = () => {
    setShowBookSuggestions(false);
    if (!author.trim()) {
      const matchedAuthor = findKnownAuthorForBook(book);
      if (matchedAuthor) {
        setAuthor(matchedAuthor);
      }
    }
  };

  const commitTags = (raw: string) => {
    const incoming = splitTagDraft(raw);
    if (incoming.length > 0) {
      setTags((prev) => normalizeTags([...prev, ...incoming]));
    }
    setTagInput('');
  };

  const handleTagInputChange = (value: string) => {
    if (value.includes(',') || value.includes('،')) {
      const parts = value.split(/[,،]/);
      const trailing = parts.pop() ?? '';
      const completed = parts.map((part) => normalizeTag(part)).filter(Boolean);
      if (completed.length > 0) {
        setTags((prev) => normalizeTags([...prev, ...completed]));
      }
      setTagInput(trailing);
      return;
    }
    setTagInput(value);
  };

  const handleTagKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (
      event.key === 'Enter' ||
      event.key === 'NumpadEnter' ||
      event.code === 'Enter'
    ) {
      event.preventDefault();
      event.stopPropagation();
      commitTags(tagInput);
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((item) => item !== tagToRemove));
  };

  const handleSwitchMode = (nextMode: AddMode) => {
    setMode(nextMode);
    setAiStubNotice(null);
    setSubmitError(null);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  const handleSave = async () => {
    if (isSaving) {
      return;
    }

    if (!isEditing && mode === 'ai') {
      setAiStubNotice('قريباً — الاستخراج بالذكاء الاصطناعي سيتوفر في المرحلة الرابعة.');
      return;
    }

    const nextErrors: ValidationErrors = {};
    if (!title.trim()) {
      nextErrors.title = 'يرجى إدخال عنوان الفائدة';
    }
    if (!content.trim()) {
      nextErrors.content = 'يرجى إدخال نص الفائدة';
    }

    if (nextErrors.title || nextErrors.content) {
      setErrors(nextErrors);
      return;
    }

    const finalTags = normalizeTags([...tags, ...splitTagDraft(tagInput)]);
    setIsSaving(true);
    setSubmitError(null);

    try {
      await onSave(
        {
          title: title.trim(),
          content: content.trim(),
          category,
          book,
          author,
          sourceRef,
          tags: finalTags,
          comment,
          favorite,
        },
        editingFaida?.id,
      );
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'تعذّر حفظ الفائدة، يرجى المحاولة مجدداً.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-faida-sheet-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={() => {
          if (!isSaving) {
            onClose();
          }
        }}
        aria-hidden="true"
      />

      <div className="sheet-surface animate-sheet-up relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-line sm:rounded-3xl">
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 id="add-faida-sheet-title" className="text-lg font-bold text-ink">
            {isEditing ? 'تعديل الفائدة' : 'إضافة فائدة جديدة'}
          </h2>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {!isEditing && (
          <div className="border-b border-line px-5 py-3">
            <div
              role="tablist"
              aria-label="طريقة إضافة الفائدة"
              className="grid grid-cols-2 gap-1.5 rounded-2xl bg-subtle p-1"
            >
              <button
                id="add-tab-manual"
                type="button"
                role="tab"
                aria-selected={mode === 'manual'}
                aria-controls="add-panel-manual"
                onClick={() => handleSwitchMode('manual')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                  mode === 'manual'
                    ? 'bg-card text-accent shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <PenLine className="h-4 w-4" aria-hidden="true" />
                <span>يدوياً</span>
              </button>

              <button
                id="add-tab-ai"
                type="button"
                role="tab"
                aria-selected={mode === 'ai'}
                aria-controls="add-panel-ai"
                onClick={() => handleSwitchMode('ai')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                  mode === 'ai'
                    ? 'bg-card text-accent shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>بالذكاء الاصطناعي</span>
              </button>
            </div>
          </div>
        )}

        <form
          onSubmit={handleFormSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-5 py-5">
            {!isEditing && mode === 'ai' ? (
              <div
                id="add-panel-ai"
                role="tabpanel"
                aria-labelledby="add-tab-ai"
                className="space-y-4"
              >
                <div className="rounded-2xl border border-dashed border-line-strong bg-subtle/60 p-6 text-center">
                  <span
                    aria-hidden="true"
                    className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"
                  >
                    <Camera className="h-6 w-6" strokeWidth={1.8} />
                  </span>
                  <p className="text-sm font-semibold text-ink">
                    التقاط أو اختيار صورة صفحة من كتاب
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    تُستخدم الصورة للاستخراج النصي الفوري فقط ولا تُحفظ في التخزين.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ai-source-text"
                    className="block text-sm font-medium text-ink"
                  >
                    أو الصق نصاً لاستخراج الفائدة
                  </label>
                  <textarea
                    id="ai-source-text"
                    rows={4}
                    placeholder="الصق فقرة من كتاب أو مقالة لاستخراج العنوان والنص والوسوم تلقائياً..."
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-3 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div
                id="add-panel-manual"
                role={isEditing ? undefined : 'tabpanel'}
                aria-labelledby={isEditing ? undefined : 'add-tab-manual'}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-title"
                    className="block text-sm font-medium text-ink"
                  >
                    عنوان الفائدة <span className="text-danger">*</span>
                  </label>
                  <input
                    id="manual-title"
                    type="text"
                    value={title}
                    onChange={(event) => {
                      setTitle(event.target.value);
                      if (errors.title) {
                        setErrors((prev) => ({ ...prev, title: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(errors.title)}
                    aria-describedby={errors.title ? 'manual-title-error' : undefined}
                    placeholder="مثال: ضابط الإعراب التقديري..."
                    className={`w-full rounded-2xl border bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:outline-none ${
                      errors.title
                        ? 'border-danger focus:border-danger'
                        : 'border-line focus:border-accent'
                    }`}
                  />
                  {errors.title && (
                    <p
                      id="manual-title-error"
                      role="alert"
                      className="text-xs font-medium text-danger"
                    >
                      {errors.title}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-content"
                    className="block text-sm font-medium text-ink"
                  >
                    نص الفائدة <span className="text-danger">*</span>
                  </label>
                  <textarea
                    id="manual-content"
                    rows={5}
                    value={content}
                    onChange={(event) => {
                      setContent(event.target.value);
                      if (errors.content) {
                        setErrors((prev) => ({ ...prev, content: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(errors.content)}
                    aria-describedby={errors.content ? 'manual-content-error' : undefined}
                    placeholder="اكتب نص الفائدة هنا مع التشكيل عند الحاجة..."
                    className={`font-faida w-full rounded-2xl border bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:outline-none ${
                      errors.content
                        ? 'border-danger focus:border-danger'
                        : 'border-line focus:border-accent'
                    }`}
                  />
                  {errors.content && (
                    <p
                      id="manual-content-error"
                      role="alert"
                      className="text-xs font-medium text-danger"
                    >
                      {errors.content}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <span
                    id="manual-category-label"
                    className="block text-sm font-medium text-ink"
                  >
                    القسم
                  </span>
                  <div
                    role="group"
                    aria-labelledby="manual-category-label"
                    className="flex flex-wrap gap-2"
                  >
                    {CATEGORIES.map((item) => {
                      const isSelected = category === item;
                      return (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setCategory(item)}
                          aria-pressed={isSelected}
                          className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                            isSelected
                              ? 'border-accent bg-accent text-accent-ink'
                              : 'border-line bg-paper text-muted hover:border-line-strong hover:text-ink'
                          }`}
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="manual-book"
                      className="block text-sm font-medium text-ink"
                    >
                      الكتاب
                    </label>
                    <input
                      id="manual-book"
                      type="text"
                      value={book}
                      onFocus={() => setShowBookSuggestions(true)}
                      onBlur={handleBookBlur}
                      onChange={(event) => {
                        setBook(event.target.value);
                        setShowBookSuggestions(true);
                      }}
                      autoComplete="off"
                      placeholder="مثال: متممة الآجرومية"
                      className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                    {showBookSuggestions && filteredBooks.length > 0 && (
                      <div
                        role="listbox"
                        aria-label="اقتراحات الكتب"
                        className="flex flex-wrap gap-1.5 pt-1"
                      >
                        {filteredBooks.map((suggestedBook) => (
                          <button
                            key={suggestedBook}
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => handleSelectBook(suggestedBook)}
                            className="rounded-xl border border-line bg-subtle px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent"
                          >
                            {suggestedBook}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="manual-author"
                      className="block text-sm font-medium text-ink"
                    >
                      المؤلف
                    </label>
                    <input
                      id="manual-author"
                      type="text"
                      value={author}
                      onFocus={() => setShowAuthorSuggestions(true)}
                      onBlur={() => setShowAuthorSuggestions(false)}
                      onChange={(event) => {
                        setAuthor(event.target.value);
                        setShowAuthorSuggestions(true);
                      }}
                      autoComplete="off"
                      placeholder="مثال: شمس الدين الحطّاب"
                      className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                    {showAuthorSuggestions && filteredAuthors.length > 0 && (
                      <div
                        role="listbox"
                        aria-label="اقتراحات المؤلفين"
                        className="flex flex-wrap gap-1.5 pt-1"
                      >
                        {filteredAuthors.map((suggestedAuthor) => (
                          <button
                            key={suggestedAuthor}
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              setAuthor(suggestedAuthor);
                              setShowAuthorSuggestions(false);
                            }}
                            className="rounded-xl border border-line bg-subtle px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent"
                          >
                            {suggestedAuthor}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-source-ref"
                    className="block text-sm font-medium text-ink"
                  >
                    الجزء / الصفحة
                  </label>
                  <input
                    id="manual-source-ref"
                    type="text"
                    value={sourceRef}
                    onChange={(event) => setSourceRef(event.target.value)}
                    placeholder="مثال: ج ١ ص ٤٥"
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="manual-tags"
                    className="block text-sm font-medium text-ink"
                  >
                    الوسوم
                  </label>

                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`إزالة وسم ${tag}`}
                          className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent hover:text-accent-ink"
                        >
                          <span>#{tag}</span>
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}

                  <input
                    id="manual-tags"
                    type="text"
                    enterKeyHint="done"
                    value={tagInput}
                    onChange={(event) => handleTagInputChange(event.target.value)}
                    onKeyDown={handleTagKeyDown}
                    onBlur={() => {
                      if (tagInput.trim()) {
                        commitTags(tagInput);
                      }
                    }}
                    placeholder="اكتب وسماً ثم اضغط إدخال أو فاصلة..."
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />

                  {filteredTagSuggestions.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-xs text-faint">وسوم مقترحة:</span>
                      {filteredTagSuggestions.map((suggestedTag) => (
                        <button
                          key={suggestedTag}
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setTags((prev) => normalizeTags([...prev, suggestedTag]));
                            setTagInput('');
                          }}
                          className="rounded-full border border-line bg-subtle/80 px-2.5 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent"
                        >
                          #{suggestedTag}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-comment"
                    className="block text-sm font-medium text-ink"
                  >
                    تعليقي الشخصي
                  </label>
                  <textarea
                    id="manual-comment"
                    rows={3}
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    placeholder="أضف تعليقك أو ربطك الشخصي (اختياري)..."
                    className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-subtle/50 px-4 py-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Star
                      className={`h-4 w-4 ${favorite ? 'fill-current text-bronze' : 'text-faint'}`}
                      aria-hidden="true"
                    />
                    <span id="manual-favorite-label">إضافة إلى المفضلة</span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={favorite}
                    aria-labelledby="manual-favorite-label"
                    onClick={() => setFavorite((prev) => !prev)}
                    className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      favorite ? 'justify-end bg-bronze' : 'justify-start bg-line-strong'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="block h-6 w-6 rounded-full bg-card shadow-xs"
                    />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-line bg-card px-5 pt-3 pb-safe">
            {aiStubNotice && (
              <div
                role="status"
                aria-live="polite"
                className="mb-3 rounded-xl bg-bronze-soft px-3.5 py-2 text-center text-xs font-medium text-bronze"
              >
                {aiStubNotice}
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="mb-3 rounded-xl bg-danger-soft px-3.5 py-2 text-center text-xs font-medium text-danger"
              >
                {submitError}
              </div>
            )}

            <div className="pb-3.5">
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={isSaving}
                className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60"
              >
                {isSaving
                  ? 'جارٍ الحفظ...'
                  : !isEditing && mode === 'ai'
                    ? 'استخراج بالذكاء الاصطناعي'
                    : isEditing
                      ? 'حفظ التعديلات'
                      : 'حفظ الفائدة'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddFaidaSheet({
  isOpen,
  editingFaida = null,
  suggestions,
  onSave,
  onClose,
}: AddFaidaSheetProps) {
  if (!isOpen) {
    return null;
  }

  const key = editingFaida ? `edit-${editingFaida.id}` : 'create-new';

  return (
    <AddFaidaDialog
      key={key}
      editingFaida={editingFaida}
      suggestions={suggestions}
      onSave={onSave}
      onClose={onClose}
    />
  );
}
