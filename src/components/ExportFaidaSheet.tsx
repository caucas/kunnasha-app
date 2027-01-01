import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileArchive,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquareText,
  Printer,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import type { Faida } from '../types/faida';
import { useScrollLock } from '../hooks/useScrollLock';
import {
  buildAnkiTsvBlob,
  buildObsidianMarkdownBlob,
  copyTextToClipboard,
  downloadBlob,
  formatFaidaPlainText,
  sanitizeExportFilename,
} from '../utils/exportFormats';
import {
  canvasToPngBlob,
  PNG_CARD_STYLE_OPTIONS,
  renderFaidaCardToCanvas,
  type PngCardStyleId,
} from '../utils/exportPng';

interface ExportFaidaSheetProps {
  faida: Faida | null;
  suspendEscape?: boolean;
  onPrint: (faida: Faida) => void;
  onClose: () => void;
}

interface ExportFaidaDialogProps {
  faida: Faida;
  suspendEscape?: boolean;
  onPrint: (faida: Faida) => void;
  onClose: () => void;
}

function canSharePngFiles(sampleBlob: Blob | null, filename: string): boolean {
  if (
    !sampleBlob ||
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof File === 'undefined'
  ) {
    return false;
  }

  try {
    const file = new File([sampleBlob], filename, { type: 'image/png' });
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

function ExportFaidaDialog({
  faida,
  suspendEscape = false,
  onPrint,
  onClose,
}: ExportFaidaDialogProps) {
  useScrollLock(true);

  const hasComment = Boolean(faida.comment?.trim());
  const [cardStyle, setCardStyle] = useState<PngCardStyleId>('classic');
  const [includeComment, setIncludeComment] = useState<boolean>(hasComment);
  const [retryToken, setRetryToken] = useState<number>(0);

  const currentRenderKey = `${faida.id}|${faida.updatedAt}|${cardStyle}|${hasComment && includeComment ? '1' : '0'}|${retryToken}`;

  const [previewState, setPreviewState] = useState<{
    completedKey: string | null;
    url: string | null;
    blob: Blob | null;
    error: string | null;
  }>({
    completedKey: null,
    url: null,
    blob: null,
    error: null,
  });

  const [isSharing, setIsSharing] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const activePreviewUrlRef = useRef<string | null>(null);
  const pendingRevokesRef = useRef<Map<string, number>>(new Map());
  const renderRequestIdRef = useRef<number>(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const isRendering = previewState.completedKey !== currentRenderKey;
  const previewUrl = previewState.url;
  const previewBlob = previewState.blob;
  const renderError =
    previewState.completedKey === currentRenderKey ? previewState.error : null;

  const safeBaseName = useMemo(
    () => sanitizeExportFilename(faida.title, faida.id),
    [faida.id, faida.title],
  );

  useEffect(() => {
    if (suspendEscape) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSharing) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSharing, onClose, suspendEscape]);

  useEffect(() => {
    const pendingRevokes = pendingRevokesRef.current;
    return () => {
      for (const [url, rafId] of pendingRevokes) {
        if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
          window.cancelAnimationFrame(rafId);
        }
        URL.revokeObjectURL(url);
      }
      pendingRevokes.clear();
      if (activePreviewUrlRef.current) {
        URL.revokeObjectURL(activePreviewUrlRef.current);
        activePreviewUrlRef.current = null;
      }
      if (copyTimerRef.current !== undefined) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const requestId = renderRequestIdRef.current + 1;
    renderRequestIdRef.current = requestId;
    let cancelled = false;

    const scheduleRevokeUrl = (url: string) => {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        const rafId = window.requestAnimationFrame(() => {
          pendingRevokesRef.current.delete(url);
          URL.revokeObjectURL(url);
        });
        pendingRevokesRef.current.set(url, rafId);
      } else {
        URL.revokeObjectURL(url);
      }
    };

    const generatePreview = async () => {
      let canvas: HTMLCanvasElement | null = null;
      try {
        canvas = await renderFaidaCardToCanvas(faida, {
          style: cardStyle,
          includeComment: hasComment && includeComment,
        });
        const blob = await canvasToPngBlob(canvas);

        if (cancelled || renderRequestIdRef.current !== requestId) {
          return;
        }

        const nextUrl = URL.createObjectURL(blob);
        if (cancelled || renderRequestIdRef.current !== requestId) {
          URL.revokeObjectURL(nextUrl);
          return;
        }

        const previousUrl = activePreviewUrlRef.current;
        activePreviewUrlRef.current = nextUrl;
        setPreviewState({
          completedKey: currentRenderKey,
          url: nextUrl,
          blob,
          error: null,
        });
        if (previousUrl) {
          scheduleRevokeUrl(previousUrl);
        }
      } catch (err) {
        if (cancelled || renderRequestIdRef.current !== requestId) {
          return;
        }
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'تعذّر إنشاء معاينة بطاقة الصورة';
        const previousUrl = activePreviewUrlRef.current;
        activePreviewUrlRef.current = null;
        if (previousUrl) {
          URL.revokeObjectURL(previousUrl);
        }
        setPreviewState({
          completedKey: currentRenderKey,
          url: null,
          blob: null,
          error: message,
        });
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    };

    void generatePreview();

    return () => {
      cancelled = true;
    };
  }, [faida, cardStyle, hasComment, includeComment, currentRenderKey]);

  const canShareImage = useMemo(
    () => canSharePngFiles(previewBlob, `${safeBaseName}.png`),
    [previewBlob, safeBaseName],
  );

  const showNotice = (message: string) => {
    setActionError(null);
    setNotice(message);
  };

  const handleSavePng = () => {
    if (!previewBlob) {
      return;
    }
    try {
      downloadBlob(previewBlob, `${safeBaseName}.png`);
      showNotice('تم حفظ بطاقة الصورة بنجاح.');
    } catch {
      setActionError('تعذّر حفظ الصورة — يرجى المحاولة مجدداً.');
    }
  };

  const handleSharePng = async () => {
    if (!previewBlob || isSharing || !canShareImage) {
      return;
    }

    setIsSharing(true);
    setActionError(null);
    try {
      const file = new File([previewBlob], `${safeBaseName}.png`, {
        type: 'image/png',
      });
      await navigator.share({
        files: [file],
        title: faida.title,
      });
      showNotice('تمت مشاركة البطاقة.');
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setActionError('تعذّرت مشاركة الصورة — يمكنك حفظها مباشرة من زر «حفظ الصورة».');
    } finally {
      setIsSharing(false);
    }
  };

  const handleExportMarkdown = () => {
    try {
      const blob = buildObsidianMarkdownBlob(faida);
      downloadBlob(blob, `${safeBaseName}.md`);
      showNotice('تم تصدير ملف Markdown بنجاح.');
    } catch {
      setActionError('تعذّر تصدير ملف Markdown — يرجى المحاولة مجدداً.');
    }
  };

  const handleCopyText = async () => {
    setActionError(null);
    try {
      await copyTextToClipboard(formatFaidaPlainText(faida));
      setCopied(true);
      showNotice('تم النسخ إلى الحافظة.');
      if (copyTimerRef.current !== undefined) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2500);
    } catch {
      setActionError('تعذّر نسخ النص — يرجى المحاولة مجدداً.');
    }
  };

  const handleExportAnki = () => {
    try {
      const blob = buildAnkiTsvBlob([faida]);
      downloadBlob(blob, `${safeBaseName}.tsv`);
      showNotice('تم تصدير بطاقة Anki بنجاح.');
    } catch {
      setActionError('تعذّر تصدير بطاقة Anki — يرجى المحاولة مجدداً.');
    }
  };

  const handlePrintPdf = () => {
    setActionError(null);
    onPrint(faida);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-faida-title"
    >
      <div
        className="backdrop-surface animate-fade-in fixed inset-0"
        onClick={() => {
          if (!isSharing) {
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
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent"
            >
              <Share2 className="h-4 w-4" strokeWidth={2} />
            </span>
            <h2 id="export-faida-title" className="text-lg font-bold text-ink">
              مشاركة وتصدير الفائدة
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSharing}
            aria-label="إغلاق"
            title="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle/60 text-muted transition-colors hover:bg-subtle hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 pt-4 pb-safe">
          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-2xl border border-accent/25 bg-accent-soft px-3.5 py-2.5 text-xs font-semibold text-accent"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Section 1: PNG Image Card */}
          <section aria-labelledby="export-png-section" className="space-y-3.5">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-accent" aria-hidden="true" />
              <h3 id="export-png-section" className="text-sm font-bold text-ink">
                بطاقة صورة (PNG)
              </h3>
            </div>

            <div className="relative flex min-h-56 items-center justify-center overflow-hidden rounded-2xl border border-line bg-subtle/70 p-3">
              {previewUrl && !renderError && (
                <img
                  src={previewUrl}
                  alt={`معاينة بطاقة: ${faida.title}`}
                  className={`max-h-72 w-auto rounded-xl border border-line/80 object-contain shadow-sm transition-opacity ${
                    isRendering ? 'opacity-50' : 'opacity-100'
                  }`}
                />
              )}

              {isRendering && (
                <div
                  role="status"
                  aria-live="polite"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-subtle/70 backdrop-blur-[1px]"
                >
                  <Loader2
                    className="h-6 w-6 animate-spin text-accent"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium text-muted">
                    جارٍ تجهيز البطاقة...
                  </span>
                </div>
              )}

              {renderError && !isRendering && (
                <div className="space-y-2.5 px-4 py-6 text-center">
                  <p className="text-xs font-medium text-danger">{renderError}</p>
                  <button
                    type="button"
                    onClick={() => setRetryToken((prev) => prev + 1)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-subtle"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>إعادة المحاولة</span>
                  </button>
                </div>
              )}
            </div>

            {/* Card Style Selector */}
            <div
              role="group"
              aria-label="نمط بطاقة الصورة"
              className="grid grid-cols-3 gap-2"
            >
              {PNG_CARD_STYLE_OPTIONS.map((option) => {
                const isSelected = cardStyle === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setCardStyle(option.id)}
                    aria-pressed={isSelected}
                    className={`flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-2.5 text-center transition-colors ${
                      isSelected
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-card text-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-10 items-center justify-center rounded-full border border-line-strong/60 shadow-2xs"
                      style={{ backgroundColor: option.swatchBg }}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: option.swatchAccent }}
                      />
                    </span>
                    <span className="text-xs font-semibold leading-snug">
                      {option.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Optional Include Comment Toggle */}
            {hasComment && (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-subtle/50 px-4 py-3">
                <div className="flex items-center gap-2 text-sm font-medium text-ink">
                  <MessageSquareText
                    className="h-4 w-4 text-accent"
                    aria-hidden="true"
                  />
                  <span id="export-include-comment-label">تضمين تعليقي</span>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={includeComment}
                  aria-labelledby="export-include-comment-label"
                  onClick={() => setIncludeComment((prev) => !prev)}
                  className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                    includeComment
                      ? 'justify-end bg-accent'
                      : 'justify-start bg-line-strong'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="block h-6 w-6 rounded-full bg-card shadow-xs"
                  />
                </button>
              </div>
            )}

            {/* Save / Share PNG Buttons */}
            <div className={`grid gap-2 ${canShareImage ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <button
                type="button"
                onClick={handleSavePng}
                disabled={isRendering || Boolean(renderError) || !previewBlob}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-55"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>حفظ الصورة</span>
              </button>

              {canShareImage && (
                <button
                  type="button"
                  onClick={() => void handleSharePng()}
                  disabled={isRendering || Boolean(renderError) || !previewBlob || isSharing}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-accent/35 bg-accent-soft px-4 py-3 text-sm font-semibold text-accent transition-colors hover:bg-accent hover:text-accent-ink disabled:opacity-55"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>{isSharing ? 'جارٍ المشاركة...' : 'مشاركة الصورة'}</span>
                </button>
              )}
            </div>
          </section>

          {/* Section 2: Other Export Formats */}
          <section
            aria-labelledby="export-other-formats-section"
            className="space-y-2.5 border-t border-line pt-4 pb-4"
          >
            <div className="flex items-center gap-2">
              <FileArchive className="h-4 w-4 text-bronze" aria-hidden="true" />
              <h3
                id="export-other-formats-section"
                className="text-sm font-bold text-ink"
              >
                صيغ أخرى
              </h3>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={handlePrintPdf}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-start transition-colors hover:bg-subtle/60"
              >
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-subtle text-ink"
                  >
                    <Printer className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-ink">طباعة / حفظ PDF</div>
                    <div className="text-xs text-muted">
                      تنسيق طباعة عربي واضح بخط Amiri
                    </div>
                  </div>
                </div>
              </button>

              <div className="flex items-stretch gap-2">
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="flex flex-1 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-start transition-colors hover:bg-subtle/60"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-subtle text-ink"
                  >
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink">
                      تصدير Markdown (Obsidian)
                    </div>
                    <div className="text-xs text-muted">ملف .md مع بيانات YAML</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyText()}
                  className={`inline-flex shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                    copied
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-subtle/70 text-ink hover:bg-subtle'
                  }`}
                >
                  {copied ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4 text-muted" aria-hidden="true" />
                  )}
                  <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportAnki}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-start transition-colors hover:bg-subtle/60"
              >
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-subtle text-ink"
                  >
                    <Layers className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-ink">
                      تصدير بطاقة Anki (.tsv)
                    </div>
                    <div className="text-xs text-muted">
                      بطاقة مراجعة جاهزة للاستيراد في Anki
                    </div>
                  </div>
                </div>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export function ExportFaidaSheet({
  faida,
  suspendEscape,
  onPrint,
  onClose,
}: ExportFaidaSheetProps) {
  if (!faida) {
    return null;
  }

  return (
    <ExportFaidaDialog
      key={faida.id}
      faida={faida}
      suspendEscape={suspendEscape}
      onPrint={onPrint}
      onClose={onClose}
    />
  );
}
