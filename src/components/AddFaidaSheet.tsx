import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  PenLine,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  normalizeTag,
  normalizeTags,
  type CreateFaidaInput,
} from '../db/database';
import type { FawaidSuggestions } from '../hooks/useFawaid';
import { useScrollLock } from '../hooks/useScrollLock';
import type { SyncMode } from '../hooks/useSync';
import { CATEGORIES, type Category, type Faida } from '../types/faida';
import {
  extractFawaidWithAI,
  type ExtractedFaidaDraft,
  type ExtractSourceHint,
} from '../utils/apiClient';
import { normalizeArabic } from '../utils/arabicSearch';
import { toArabicDigits } from '../utils/formatters';
import {
  compressImageFile,
  formatArabicFileSize,
  type CompressedImageResult,
} from '../utils/imageCompression';
import { AiDraftsReview, type SelectableDraft } from './AiDraftsReview';

type AddMode = 'manual' | 'ai';
type AiInputMode = 'image' | 'text';
type AiStep = 'input' | 'review-single' | 'review-multi' | 'edit-multi-item';

const MAX_CLIENT_TEXT_LENGTH = 20_000;
const MAX_SOURCE_HINT_LENGTH = 300;

interface AddFaidaSheetProps {
  isOpen: boolean;
  editingFaida?: Faida | null;
  suggestions: FawaidSuggestions;
  syncMode: SyncMode;
  suspendEscape?: boolean;
  onOpenSync: () => void;
  onSessionExpired?: (message?: string) => void;
  onSave: (input: CreateFaidaInput, editingId?: string) => Promise<void>;
  onSaveMany: (
    inputs: CreateFaidaInput[],
    onItemSaved?: (index: number) => void,
  ) => Promise<void>;
  onClose: () => void;
}

interface AddFaidaDialogProps {
  editingFaida: Faida | null;
  suggestions: FawaidSuggestions;
  syncMode: SyncMode;
  suspendEscape?: boolean;
  onOpenSync: () => void;
  onSessionExpired?: (message?: string) => void;
  onSave: (input: CreateFaidaInput, editingId?: string) => Promise<void>;
  onSaveMany: (
    inputs: CreateFaidaInput[],
    onItemSaved?: (index: number) => void,
  ) => Promise<void>;
  onClose: () => void;
}

interface ValidationErrors {
  title?: string;
  content?: string;
}

interface PreparedImage {
  previewUrl: string;
  compressed: CompressedImageResult;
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
  syncMode,
  suspendEscape = false,
  onOpenSync,
  onSessionExpired,
  onSave,
  onSaveMany,
  onClose,
}: AddFaidaDialogProps) {
  useScrollLock(true);

  const isEditing = editingFaida !== null;
  const [mode, setMode] = useState<AddMode>('manual');

  // Manual / review form fields
  const [title, setTitle] = useState(editingFaida?.title ?? '');
  const [content, setContent] = useState(editingFaida?.content ?? '');
  const [category, setCategory] = useState<Category>(
    editingFaida?.category ?? CATEGORIES[0],
  );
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
  const [isSaving, setIsSaving] = useState(false);

  // AI ingestion state (preserved when returning to input)
  const [aiStep, setAiStep] = useState<AiStep>('input');
  const [aiInputMode, setAiInputMode] = useState<AiInputMode>('image');
  const [preparedImage, setPreparedImage] = useState<PreparedImage | null>(null);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [aiText, setAiText] = useState('');
  const [showSourceHint, setShowSourceHint] = useState(false);
  const [hintBook, setHintBook] = useState('');
  const [hintAuthor, setHintAuthor] = useState('');
  const [hintSourceRef, setHintSourceRef] = useState('');
  const [showHintBookSuggestions, setShowHintBookSuggestions] = useState(false);
  const [showHintAuthorSuggestions, setShowHintAuthorSuggestions] = useState(false);

  const [isExtracting, setIsExtracting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAuthRequired, setAiAuthRequired] = useState(false);
  const [aiWarning, setAiWarning] = useState<string | null>(null);
  const [multiDrafts, setMultiDrafts] = useState<SelectableDraft[]>([]);
  const [editingDraftLocalId, setEditingDraftLocalId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const isMountedRef = useRef(true);
  const compressionIdRef = useRef(0);

  // Always revoke preview object URL and invalidate pending compressions on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      compressionIdRef.current += 1;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (suspendEscape) {
      return;
    }

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving && !isExtracting) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExtracting, isSaving, onClose, suspendEscape]);

  const filterSuggestions = (list: readonly string[], rawValue: string): string[] => {
    const query = normalizeArabic(rawValue.trim());
    return list
      .filter((item) => {
        if (!query) {
          return true;
        }
        const normalized = normalizeArabic(item);
        return normalized.includes(query) && item !== rawValue.trim();
      })
      .slice(0, 5);
  };

  const filteredBooks = useMemo(
    () => filterSuggestions(suggestions.books, book),
    [book, suggestions.books],
  );
  const filteredAuthors = useMemo(
    () => filterSuggestions(suggestions.authors, author),
    [author, suggestions.authors],
  );
  const filteredHintBooks = useMemo(
    () => filterSuggestions(suggestions.books, hintBook),
    [hintBook, suggestions.books],
  );
  const filteredHintAuthors = useMemo(
    () => filterSuggestions(suggestions.authors, hintAuthor),
    [hintAuthor, suggestions.authors],
  );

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

  const handleSelectHintBook = (selectedBook: string) => {
    setHintBook(selectedBook);
    setShowHintBookSuggestions(false);
    if (!hintAuthor.trim()) {
      const matchedAuthor = suggestions.bookAuthors[selectedBook];
      if (matchedAuthor) {
        setHintAuthor(matchedAuthor);
      }
    }
  };

  const handleHintBookBlur = () => {
    setShowHintBookSuggestions(false);
    if (!hintAuthor.trim()) {
      const matchedAuthor = findKnownAuthorForBook(hintBook);
      if (matchedAuthor) {
        setHintAuthor(matchedAuthor);
      }
    }
  };

  const populateFormFromDraft = (draft: ExtractedFaidaDraft) => {
    setTitle(draft.title);
    setContent(draft.content);
    setCategory(draft.category);
    setBook(draft.book ?? '');
    setAuthor(draft.author ?? '');
    setSourceRef(draft.sourceRef ?? '');
    setTags(normalizeTags(draft.tags));
    setTagInput('');
    setComment(draft.comment ?? '');
    setFavorite(false);
    setErrors({});
    setSubmitError(null);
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
    if (
      isExtracting ||
      isSaving ||
      isCompressingImage ||
      (!isEditing && mode === 'ai' && aiStep === 'edit-multi-item')
    ) {
      return;
    }
    setMode(nextMode);
    setSubmitError(null);
    setAiError(null);
  };

  const clearPreparedImage = () => {
    compressionIdRef.current += 1;
    setIsCompressingImage(false);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreparedImage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleImageFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset immediately so picking the exact same file again triggers onChange
    event.target.value = '';
    if (!file) {
      return;
    }

    const requestId = compressionIdRef.current + 1;
    compressionIdRef.current = requestId;

    setAiError(null);
    setAiWarning(null);
    setAiAuthRequired(false);
    setIsCompressingImage(true);

    try {
      const compressed = await compressImageFile(file);
      if (!isMountedRef.current || compressionIdRef.current !== requestId) {
        return;
      }

      const previewUrl = URL.createObjectURL(file);
      if (!isMountedRef.current || compressionIdRef.current !== requestId) {
        URL.revokeObjectURL(previewUrl);
        return;
      }

      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = previewUrl;
      setPreparedImage({ previewUrl, compressed });
    } catch (err) {
      if (!isMountedRef.current || compressionIdRef.current !== requestId) {
        return;
      }
      clearPreparedImage();
      setAiError(
        err instanceof Error ? err.message : 'تعذّرت معالجة الصورة المختارة',
      );
    } finally {
      if (isMountedRef.current && compressionIdRef.current === requestId) {
        setIsCompressingImage(false);
      }
    }
  };

  const buildSourceHint = (): ExtractSourceHint | undefined => {
    const cleanedBook = hintBook.trim();
    const cleanedAuthor = hintAuthor.trim();
    const cleanedRef = hintSourceRef.trim();
    if (!cleanedBook && !cleanedAuthor && !cleanedRef) {
      return undefined;
    }
    return {
      ...(cleanedBook ? { book: cleanedBook } : {}),
      ...(cleanedAuthor ? { author: cleanedAuthor } : {}),
      ...(cleanedRef ? { sourceRef: cleanedRef } : {}),
    };
  };

  const handleExtractWithAI = async () => {
    if (isExtracting || isCompressingImage) {
      return;
    }

    setAiError(null);
    setAiWarning(null);
    setAiAuthRequired(false);

    if (syncMode !== 'authenticated') {
      setAiAuthRequired(true);
      setAiError(
        syncMode === 'local'
          ? 'الاستخراج بالذكاء الاصطناعي غير متاح في الوضع المحلي — يتطلب خادماً متصلاً.'
          : 'يرجى تسجيل الدخول من «المزامنة والحساب» لاستخدام الاستخراج بالذكاء الاصطناعي.',
      );
      return;
    }

    if (aiInputMode === 'image' && !preparedImage) {
      setAiError('يرجى التقاط صورة أو اختيارها من الجهاز أولاً');
      return;
    }

    const trimmedText = aiText.trim();
    if (aiInputMode === 'text') {
      if (!trimmedText) {
        setAiError('يرجى لصق نص أو ملخص لاستخراج الفوائد منه');
        return;
      }
      if (trimmedText.length > MAX_CLIENT_TEXT_LENGTH) {
        setAiError('النص المُدخل طويل جداً — الحد الأقصى ٢٠٬٠٠٠ حرف');
        return;
      }
    }

    setIsExtracting(true);
    try {
      const sourceHint = buildSourceHint();
      const result =
        aiInputMode === 'image' && preparedImage
          ? await extractFawaidWithAI({
              mode: 'image',
              imageBase64: preparedImage.compressed.base64,
              mimeType: preparedImage.compressed.mimeType,
              ...(sourceHint ? { sourceHint } : {}),
            })
          : await extractFawaidWithAI({
              mode: 'text',
              text: trimmedText,
              ...(sourceHint ? { sourceHint } : {}),
            });

      if (!isMountedRef.current) {
        return;
      }

      if (!result.ok) {
        if (result.code === 'unauthorized') {
          setAiAuthRequired(true);
          onSessionExpired?.(result.message);
        } else if (result.code === 'unavailable') {
          setAiAuthRequired(true);
        }
        setAiError(result.message);
        return;
      }

      if (result.drafts.length === 0) {
        setAiWarning(
          result.warning ??
            'لم يُعثر على نص فائدة واضح للاستخراج — جرّب صورة أوضح أو نصاً آخر.',
        );
        return;
      }

      if (result.drafts.length === 1) {
        populateFormFromDraft(result.drafts[0]!);
        setAiWarning(result.warning ?? null);
        setAiStep('review-single');
        return;
      }

      const timestamp = Date.now();
      setMultiDrafts(
        result.drafts.map((draft, index) => ({
          localId: `draft-${timestamp}-${index}`,
          selected: true,
          draft,
        })),
      );
      setAiWarning(result.warning ?? null);
      setAiStep('review-multi');
    } finally {
      if (isMountedRef.current) {
        setIsExtracting(false);
      }
    }
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  const validateManualFields = (): CreateFaidaInput | null => {
    const nextErrors: ValidationErrors = {};
    if (!title.trim()) {
      nextErrors.title = 'يرجى إدخال عنوان الفائدة';
    }
    if (!content.trim()) {
      nextErrors.content = 'يرجى إدخال نص الفائدة';
    }

    if (nextErrors.title || nextErrors.content) {
      setErrors(nextErrors);
      return null;
    }

    const finalTags = normalizeTags([...tags, ...splitTagDraft(tagInput)]);
    return {
      title: title.trim(),
      content: content.trim(),
      category,
      book,
      author,
      sourceRef,
      tags: finalTags,
      comment,
      favorite,
    };
  };

  const handleSaveManualOrSingle = async () => {
    if (isSaving) {
      return;
    }

    const payload = validateManualFields();
    if (!payload) {
      return;
    }

    // Editing one draft inside multi-draft preview updates that draft in memory
    if (!isEditing && mode === 'ai' && aiStep === 'edit-multi-item' && editingDraftLocalId) {
      const updatedDraft: ExtractedFaidaDraft = {
        title: payload.title,
        content: payload.content,
        category: payload.category,
        tags: payload.tags ?? [],
        ...(payload.book?.trim() ? { book: payload.book.trim() } : {}),
        ...(payload.author?.trim() ? { author: payload.author.trim() } : {}),
        ...(payload.sourceRef?.trim() ? { sourceRef: payload.sourceRef.trim() } : {}),
        ...(payload.comment?.trim() ? { comment: payload.comment.trim() } : {}),
      };

      setMultiDrafts((prev) =>
        prev.map((item) =>
          item.localId === editingDraftLocalId
            ? { ...item, draft: updatedDraft }
            : item,
        ),
      );
      setEditingDraftLocalId(null);
      setAiStep('review-multi');
      return;
    }

    setIsSaving(true);
    setSubmitError(null);
    try {
      await onSave(payload, editingFaida?.id);
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'تعذّر حفظ الفائدة، يرجى المحاولة مجدداً.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const selectedMultiDrafts = useMemo(
    () => multiDrafts.filter((item) => item.selected),
    [multiDrafts],
  );

  const handleSaveSelectedDrafts = async () => {
    if (isSaving || selectedMultiDrafts.length === 0) {
      return;
    }

    setIsSaving(true);
    setSubmitError(null);

    const batch = selectedMultiDrafts;
    const savedLocalIds = new Set<string>();

    try {
      const inputs: CreateFaidaInput[] = batch.map(({ draft }) => ({
        title: draft.title,
        content: draft.content,
        category: draft.category,
        book: draft.book,
        author: draft.author,
        sourceRef: draft.sourceRef,
        tags: draft.tags,
        comment: draft.comment,
        favorite: false,
      }));
      await onSaveMany(inputs, (savedIndex) => {
        const savedItem = batch[savedIndex];
        if (savedItem) {
          savedLocalIds.add(savedItem.localId);
        }
      });
      onClose();
    } catch (err) {
      if (savedLocalIds.size > 0) {
        const remaining = multiDrafts.filter((item) => !savedLocalIds.has(item.localId));
        setMultiDrafts(remaining);
        if (remaining.length === 0) {
          setAiStep('input');
        }
      }
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'تعذّر حفظ الفوائد المحددة، يرجى المحاولة مجدداً.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleDraftSelect = (localId: string) => {
    setMultiDrafts((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, selected: !item.selected } : item,
      ),
    );
  };

  const handleEditMultiDraft = (localId: string) => {
    const target = multiDrafts.find((item) => item.localId === localId);
    if (!target) {
      return;
    }
    populateFormFromDraft(target.draft);
    setEditingDraftLocalId(localId);
    setAiStep('edit-multi-item');
  };

  const handleRemoveMultiDraft = (localId: string) => {
    const remaining = multiDrafts.filter((item) => item.localId !== localId);
    setMultiDrafts(remaining);
    if (remaining.length === 0) {
      setAiStep('input');
      setSubmitError(null);
    }
  };

  const showingManualForm =
    isEditing ||
    mode === 'manual' ||
    (mode === 'ai' && (aiStep === 'review-single' || aiStep === 'edit-multi-item'));

  const isReviewingSingleAi = !isEditing && mode === 'ai' && aiStep === 'review-single';
  const isEditingMultiDraft = !isEditing && mode === 'ai' && aiStep === 'edit-multi-item';
  const isReviewingMultiAi = !isEditing && mode === 'ai' && aiStep === 'review-multi';
  const isAiInputScreen = !isEditing && mode === 'ai' && aiStep === 'input';
  const disableModeTabs =
    isExtracting || isSaving || isCompressingImage || isEditingMultiDraft;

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
          if (!isSaving && !isExtracting) {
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
            {isEditing
              ? 'تعديل الفائدة'
              : isEditingMultiDraft
                ? 'تعديل المسودة'
                : 'إضافة فائدة جديدة'}
          </h2>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving || isExtracting}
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
                disabled={disableModeTabs}
                aria-selected={mode === 'manual'}
                aria-controls="add-panel-manual"
                onClick={() => handleSwitchMode('manual')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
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
                disabled={disableModeTabs}
                aria-selected={mode === 'ai'}
                aria-controls="add-panel-ai"
                onClick={() => handleSwitchMode('ai')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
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
            {isAiInputScreen && (
              <div
                id="add-panel-ai"
                role="tabpanel"
                aria-labelledby="add-tab-ai"
                className="space-y-4"
              >
                {syncMode !== 'authenticated' && (
                  <div className="rounded-2xl border border-bronze/35 bg-bronze-soft/70 p-3.5">
                    <div className="flex items-start gap-2.5">
                      <Lock
                        className="mt-0.5 h-4 w-4 shrink-0 text-bronze"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1 space-y-2">
                        <p className="text-xs font-semibold leading-relaxed text-ink">
                          {syncMode === 'local'
                            ? 'الاستخراج بالذكاء الاصطناعي يتطلب خادماً متصلاً — يعمل التطبيق حالياً محلياً.'
                            : 'يلزم تسجيل الدخول عبر «المزامنة والحساب» لاستخدام الاستخراج بالذكاء الاصطناعي.'}
                        </p>
                        <button
                          type="button"
                          onClick={onOpenSync}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-card px-3 py-1.5 text-xs font-semibold text-accent shadow-xs transition-colors hover:bg-accent-soft"
                        >
                          <span>فتح المزامنة والحساب</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div
                  role="group"
                  aria-label="نوع المحتوى للاستخراج"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setAiInputMode('image');
                      setAiError(null);
                      setAiWarning(null);
                    }}
                    aria-pressed={aiInputMode === 'image'}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      aiInputMode === 'image'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-paper text-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    <span>صورة صفحة</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAiInputMode('text');
                      setAiError(null);
                      setAiWarning(null);
                    }}
                    aria-pressed={aiInputMode === 'text'}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      aiInputMode === 'text'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-paper text-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    <span>نص أو ملخص</span>
                  </button>
                </div>

                {aiInputMode === 'image' ? (
                  <div className="space-y-3">
                    <input
                      ref={fileInputRef}
                      id="ai-image-file-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      disabled={isCompressingImage || isExtracting}
                      onChange={handleImageFileChange}
                      className="sr-only text-base"
                    />

                    {preparedImage ? (
                      <div className="overflow-hidden rounded-2xl border border-line bg-subtle/40">
                        <img
                          src={preparedImage.previewUrl}
                          alt="معاينة صورة الصفحة المختارة"
                          className="max-h-56 w-full object-contain bg-subtle/70"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3.5 py-2.5 text-xs">
                          <span className="font-medium text-muted">
                            {toArabicDigits(preparedImage.compressed.width)} ×{' '}
                            {toArabicDigits(preparedImage.compressed.height)} ·{' '}
                            {formatArabicFileSize(preparedImage.compressed.sizeBytes)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isCompressingImage || isExtracting}
                              onClick={() => fileInputRef.current?.click()}
                              className="inline-flex items-center gap-1 rounded-xl border border-line bg-card px-2.5 py-1 font-medium text-ink transition-colors hover:bg-subtle disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 text-muted ${
                                  isCompressingImage ? 'animate-spin' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <span>{isCompressingImage ? 'جارٍ الضغط...' : 'تغيير'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isExtracting}
                              onClick={clearPreparedImage}
                              aria-label="إزالة الصورة"
                              className="inline-flex items-center gap-1 rounded-xl border border-danger/25 bg-danger-soft/70 px-2.5 py-1 font-medium text-danger transition-colors hover:bg-danger-soft disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>إزالة</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <label
                        htmlFor="ai-image-file-input"
                        aria-disabled={isCompressingImage || isExtracting}
                        className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-subtle/60 px-5 py-7 text-center transition-colors ${
                          isCompressingImage || isExtracting
                            ? 'pointer-events-none cursor-wait opacity-70'
                            : 'cursor-pointer hover:border-accent hover:bg-accent-soft/30'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent"
                        >
                          {isCompressingImage ? (
                            <Loader2 className="h-6 w-6 animate-spin" />
                          ) : (
                            <Camera className="h-6 w-6" strokeWidth={1.8} />
                          )}
                        </span>
                        <span className="text-sm font-semibold text-ink">
                          {isCompressingImage
                            ? 'جارٍ ضغط الصورة وتجهيزها...'
                            : 'التقاط صورة صفحة أو اختيارها من الجهاز'}
                        </span>
                        <span className="mt-1 text-xs leading-relaxed text-muted">
                          تُضغط الصورة محلياً وتُستخدم للاستخراج النصي فقط ولا تُحفظ في التخزين.
                        </span>
                      </label>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="ai-source-text"
                        className="block text-sm font-medium text-ink"
                      >
                        النص أو الملخص
                      </label>
                      <span className="text-xs text-faint">
                        {toArabicDigits(aiText.length)} / ٢٠٬٠٠٠
                      </span>
                    </div>
                    <textarea
                      id="ai-source-text"
                      rows={6}
                      value={aiText}
                      onChange={(event) => {
                        setAiText(event.target.value);
                        if (aiError) {
                          setAiError(null);
                        }
                      }}
                      placeholder="الصق فقرة من كتاب أو تفريغ درس أو ملخصاً لاستخراج الفوائد العلمية وتشكيلها..."
                      className="font-faida w-full rounded-2xl border border-line bg-paper px-3.5 py-3 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                  </div>
                )}

                <div className="rounded-2xl border border-line bg-subtle/40">
                  <button
                    type="button"
                    onClick={() => setShowSourceHint((prev) => !prev)}
                    aria-expanded={showSourceHint}
                    className="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-xs font-semibold text-ink transition-colors hover:bg-subtle/70"
                  >
                    <span className="inline-flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-accent" aria-hidden="true" />
                      <span>بيانات المصدر (اختياري)</span>
                    </span>
                    {showSourceHint ? (
                      <ChevronUp className="h-4 w-4 text-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />
                    )}
                  </button>

                  {showSourceHint && (
                    <div className="space-y-3 border-t border-line px-4 py-3.5">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="ai-hint-book"
                          className="block text-xs font-medium text-ink"
                        >
                          الكتاب
                        </label>
                        <input
                          id="ai-hint-book"
                          type="text"
                          maxLength={MAX_SOURCE_HINT_LENGTH}
                          value={hintBook}
                          onFocus={() => setShowHintBookSuggestions(true)}
                          onBlur={handleHintBookBlur}
                          onChange={(event) => {
                            setHintBook(event.target.value);
                            setShowHintBookSuggestions(true);
                          }}
                          autoComplete="off"
                          placeholder="مثال: متممة الآجرومية"
                          className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                        />
                        {showHintBookSuggestions && filteredHintBooks.length > 0 && (
                          <div
                            role="listbox"
                            aria-label="اقتراحات كتب المصدر"
                            className="flex flex-wrap gap-1.5 pt-1"
                          >
                            {filteredHintBooks.map((suggestedBook) => (
                              <button
                                key={suggestedBook}
                                type="button"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => handleSelectHintBook(suggestedBook)}
                                className="rounded-xl border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent"
                              >
                                {suggestedBook}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="ai-hint-author"
                          className="block text-xs font-medium text-ink"
                        >
                          المؤلف
                        </label>
                        <input
                          id="ai-hint-author"
                          type="text"
                          maxLength={MAX_SOURCE_HINT_LENGTH}
                          value={hintAuthor}
                          onFocus={() => setShowHintAuthorSuggestions(true)}
                          onBlur={() => setShowHintAuthorSuggestions(false)}
                          onChange={(event) => {
                            setHintAuthor(event.target.value);
                            setShowHintAuthorSuggestions(true);
                          }}
                          autoComplete="off"
                          placeholder="مثال: شمس الدين الحطّاب"
                          className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                        />
                        {showHintAuthorSuggestions && filteredHintAuthors.length > 0 && (
                          <div
                            role="listbox"
                            aria-label="اقتراحات مؤلفي المصدر"
                            className="flex flex-wrap gap-1.5 pt-1"
                          >
                            {filteredHintAuthors.map((suggestedAuthor) => (
                              <button
                                key={suggestedAuthor}
                                type="button"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => {
                                  setHintAuthor(suggestedAuthor);
                                  setShowHintAuthorSuggestions(false);
                                }}
                                className="rounded-xl border border-line bg-card px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent"
                              >
                                {suggestedAuthor}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="ai-hint-source-ref"
                          className="block text-xs font-medium text-ink"
                        >
                          الجزء / الصفحة
                        </label>
                        <input
                          id="ai-hint-source-ref"
                          type="text"
                          maxLength={MAX_SOURCE_HINT_LENGTH}
                          value={hintSourceRef}
                          onChange={(event) => setHintSourceRef(event.target.value)}
                          placeholder="مثال: ج ١ ص ٤٥"
                          className="w-full rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {aiWarning && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-2xl border border-bronze/35 bg-bronze-soft/80 px-3.5 py-2.5 text-xs leading-relaxed text-bronze"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{aiWarning}</span>
                  </div>
                )}

                {aiError && (
                  <div
                    role="alert"
                    className="space-y-2 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{aiError}</span>
                    </div>
                    {aiAuthRequired && syncMode === 'authenticated' && (
                      <button
                        type="button"
                        onClick={onOpenSync}
                        className="rounded-xl bg-card px-3 py-1.5 text-xs font-semibold text-accent shadow-xs transition-colors hover:bg-accent-soft"
                      >
                        فتح المزامنة والحساب
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {isReviewingMultiAi && (
              <div
                id="add-panel-ai"
                role="tabpanel"
                aria-labelledby="add-tab-ai"
              >
                <AiDraftsReview
                  items={multiDrafts}
                  warning={aiWarning}
                  isSaving={isSaving}
                  onToggleSelect={handleToggleDraftSelect}
                  onEditDraft={handleEditMultiDraft}
                  onRemoveDraft={handleRemoveMultiDraft}
                  onBackToInput={() => {
                    setAiStep('input');
                    setSubmitError(null);
                  }}
                />
              </div>
            )}

            {showingManualForm && (
              <div
                id={mode === 'manual' ? 'add-panel-manual' : 'add-panel-ai'}
                role={isEditing ? undefined : 'tabpanel'}
                aria-labelledby={
                  isEditing
                    ? undefined
                    : mode === 'manual'
                      ? 'add-tab-manual'
                      : 'add-tab-ai'
                }
                className="space-y-4"
              >
                {isReviewingSingleAi && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-accent/25 bg-accent-soft/70 px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                        <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>تم الاستخراج — راجع البيانات قبل الحفظ</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setAiStep('input');
                          setSubmitError(null);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink"
                      >
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>رجوع</span>
                      </button>
                    </div>

                    {aiWarning && (
                      <div
                        role="status"
                        className="flex items-start gap-2 rounded-2xl border border-bronze/35 bg-bronze-soft/80 px-3.5 py-2.5 text-xs leading-relaxed text-bronze"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{aiWarning}</span>
                      </div>
                    )}
                  </div>
                )}

                {isEditingMultiDraft && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-accent/25 bg-accent-soft/70 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-accent">
                      تعديل المسودة قبل الحفظ
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDraftLocalId(null);
                        setAiStep('review-multi');
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl px-2 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>رجوع للقائمة</span>
                    </button>
                  </div>
                )}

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

                {!isEditingMultiDraft && (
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
                )}
              </div>
            )}
          </div>

          <div className="border-t border-line bg-card px-5 pt-3 pb-safe">
            {submitError && (
              <div
                role="alert"
                className="mb-3 rounded-xl bg-danger-soft px-3.5 py-2 text-center text-xs font-medium text-danger"
              >
                {submitError}
              </div>
            )}

            <div className="pb-3.5">
              {isAiInputScreen && (
                <button
                  type="button"
                  onClick={() => void handleExtractWithAI()}
                  disabled={isExtracting || isCompressingImage}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60"
                >
                  {isExtracting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>جارٍ القراءة والاستخراج...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>استخراج الفوائد</span>
                    </>
                  )}
                </button>
              )}

              {isReviewingMultiAi && (
                <button
                  type="button"
                  onClick={() => void handleSaveSelectedDrafts()}
                  disabled={isSaving || selectedMultiDrafts.length === 0}
                  className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60"
                >
                  {isSaving
                    ? 'جارٍ الحفظ...'
                    : `حفظ المحدد (${toArabicDigits(selectedMultiDrafts.length)})`}
                </button>
              )}

              {showingManualForm && (
                <button
                  type="button"
                  onClick={() => void handleSaveManualOrSingle()}
                  disabled={isSaving}
                  className="w-full rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:scale-[0.99] disabled:opacity-60"
                >
                  {isSaving
                    ? 'جارٍ الحفظ...'
                    : isEditingMultiDraft
                      ? 'اعتماد التعديل'
                      : isEditing
                        ? 'حفظ التعديلات'
                        : 'حفظ الفائدة'}
                </button>
              )}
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
  syncMode,
  suspendEscape,
  onOpenSync,
  onSessionExpired,
  onSave,
  onSaveMany,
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
      syncMode={syncMode}
      suspendEscape={suspendEscape}
      onOpenSync={onOpenSync}
      onSessionExpired={onSessionExpired}
      onSave={onSave}
      onSaveMany={onSaveMany}
      onClose={onClose}
    />
  );
}
