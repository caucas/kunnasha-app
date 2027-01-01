import type { Faida } from '../types/faida';

export const PNG_CARD_WIDTH = 1080;
export const PNG_CARD_MIN_HEIGHT = 1080;
export const PNG_CARD_MAX_HEIGHT = 2400;

export type PngCardStyleId = 'classic' | 'night' | 'emerald';

export interface PngCardStyleOption {
  id: PngCardStyleId;
  label: string;
  description: string;
  swatchBg: string;
  swatchAccent: string;
  swatchText: string;
}

interface CardPalette {
  background: string;
  surface: string;
  outerBorder: string;
  innerBorder: string;
  cornerAccent: string;
  ink: string;
  muted: string;
  faint: string;
  accent: string;
  bronze: string;
  chipBg: string;
  chipText: string;
  chipBorder: string;
  commentBg: string;
  commentBar: string;
  commentLabel: string;
  divider: string;
}

export const PNG_CARD_STYLE_OPTIONS: readonly PngCardStyleOption[] = [
  {
    id: 'classic',
    label: 'ورقي كلاسيكي',
    description: 'ورق دافئ وحبر هادئ',
    swatchBg: '#FAF8F3',
    swatchAccent: '#1B6B52',
    swatchText: '#1C1917',
  },
  {
    id: 'night',
    label: 'ليلي هادئ',
    description: 'خلفية داكنة مريحة للعين',
    swatchBg: '#141412',
    swatchAccent: '#D4A158',
    swatchText: '#F2EFE9',
  },
  {
    id: 'emerald',
    label: 'أخضر تراثي',
    description: 'زمردي عميق وإطار برونزي',
    swatchBg: '#102E24',
    swatchAccent: '#C79A59',
    swatchText: '#F7F3E8',
  },
] as const;

const CARD_PALETTES: Record<PngCardStyleId, CardPalette> = {
  classic: {
    background: '#FAF8F3',
    surface: '#FDFBF6',
    outerBorder: '#DDD5C5',
    innerBorder: '#EAE3D6',
    cornerAccent: '#96642A',
    ink: '#1C1917',
    muted: '#57534E',
    faint: '#78716C',
    accent: '#1B6B52',
    bronze: '#96642A',
    chipBg: '#E8F3EE',
    chipText: '#1B6B52',
    chipBorder: '#C7E2D6',
    commentBg: '#F3EEE4',
    commentBar: '#1B6B52',
    commentLabel: '#1B6B52',
    divider: '#E2DACE',
  },
  night: {
    background: '#141412',
    surface: '#191916',
    outerBorder: '#2D2B26',
    innerBorder: '#24231F',
    cornerAccent: '#D4A158',
    ink: '#F2EFE9',
    muted: '#B5AEA3',
    faint: '#8D877D',
    accent: '#4AA684',
    bronze: '#D4A158',
    chipBg: '#1C2E26',
    chipText: '#6BC9A5',
    chipBorder: '#2A473A',
    commentBg: '#1E1D1A',
    commentBar: '#D4A158',
    commentLabel: '#D4A158',
    divider: '#2E2C27',
  },
  emerald: {
    background: '#102E24',
    surface: '#133529',
    outerBorder: '#C79A59',
    innerBorder: '#245242',
    cornerAccent: '#DFB676',
    ink: '#F7F3E8',
    muted: '#D2DDD6',
    faint: '#9FB8AC',
    accent: '#DFB676',
    bronze: '#C79A59',
    chipBg: '#1A4536',
    chipText: '#F2D6A0',
    chipBorder: '#9A7844',
    commentBg: '#0C251D',
    commentBar: '#C79A59',
    commentLabel: '#E4BF80',
    divider: '#285847',
  },
};

export interface RenderFaidaCardOptions {
  style?: PngCardStyleId;
  includeComment?: boolean;
  canvas?: HTMLCanvasElement;
}

export interface WrappedLine {
  text: string;
  paragraphEnd: boolean;
}

const UI_FONT_FAMILY = '"IBM Plex Sans Arabic", system-ui, -apple-system, sans-serif';
const BOOK_FONT_FAMILY = '"Amiri", Georgia, serif';
const ARABIC_FONT_SAMPLE = 'كُنّاشةُ الفوائدِ العِلميَّةِ';
const COMBINING_MARK_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0300-\u036F]/;
const TRAILING_PUNCTUATION_RE = /[،؛:,.!؟\-\s]+$/u;

export function splitArabicClusters(word: string): string[] {
  const codePoints = Array.from(word);
  const clusters: string[] = [];

  for (const ch of codePoints) {
    if (COMBINING_MARK_RE.test(ch) && clusters.length > 0) {
      clusters[clusters.length - 1] += ch;
    } else {
      clusters.push(ch);
    }
  }

  return clusters;
}

function measureTextWidth(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  text: string,
): number {
  const metrics = ctx.measureText(text);
  return typeof metrics?.width === 'number' && Number.isFinite(metrics.width)
    ? metrics.width
    : text.length * 18;
}

function breakLongWord(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  word: string,
  maxWidth: number,
): string[] {
  const clusters = splitArabicClusters(word);
  if (clusters.length <= 1) {
    return [word];
  }

  const pieces: string[] = [];
  let current = '';

  for (const cluster of clusters) {
    const candidate = current + cluster;
    if (current && measureTextWidth(ctx, candidate) > maxWidth) {
      pieces.push(current);
      current = cluster;
    } else {
      current = candidate;
    }
  }

  if (current) {
    pieces.push(current);
  }

  return pieces;
}

export function wrapCanvasText(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  text: string,
  maxWidth: number,
): WrappedLine[] {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  const paragraphs = normalized
    .split('\n')
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  const result: WrappedLine[] = [];

  for (let pIndex = 0; pIndex < paragraphs.length; pIndex += 1) {
    const paragraph = paragraphs[pIndex]!;
    const words = paragraph.split(/\s+/).filter(Boolean);
    const paragraphLines: string[] = [];
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (measureTextWidth(ctx, candidate) <= maxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        paragraphLines.push(currentLine);
      }

      if (measureTextWidth(ctx, word) <= maxWidth) {
        currentLine = word;
      } else {
        const chunks = breakLongWord(ctx, word, maxWidth);
        for (let i = 0; i < chunks.length - 1; i += 1) {
          paragraphLines.push(chunks[i]!);
        }
        currentLine = chunks[chunks.length - 1] ?? '';
      }
    }

    if (currentLine) {
      paragraphLines.push(currentLine);
    }

    for (let lIndex = 0; lIndex < paragraphLines.length; lIndex += 1) {
      const isLastInParagraph =
        lIndex === paragraphLines.length - 1 && pIndex < paragraphs.length - 1;
      result.push({
        text: paragraphLines[lIndex]!,
        paragraphEnd: isLastInParagraph,
      });
    }
  }

  return result;
}

function fitWithEllipsis(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  line: string,
  maxWidth: number,
): string {
  const base = line.replace(TRAILING_PUNCTUATION_RE, '').trim();
  if (!base) {
    return '…';
  }

  const withEllipsis = `${base}…`;
  if (measureTextWidth(ctx, withEllipsis) <= maxWidth) {
    return withEllipsis;
  }

  const words = base.split(/\s+/).filter(Boolean);
  while (words.length > 1) {
    words.pop();
    const candidate = `${words.join(' ').replace(TRAILING_PUNCTUATION_RE, '')}…`;
    if (measureTextWidth(ctx, candidate) <= maxWidth) {
      return candidate;
    }
  }

  // Fallback for a single very long token: trim by Arabic grapheme clusters so tashkeel stays intact
  const clusters = splitArabicClusters(words[0] ?? base);
  while (clusters.length > 1) {
    clusters.pop();
    const candidate = `${clusters.join('').replace(TRAILING_PUNCTUATION_RE, '')}…`;
    if (measureTextWidth(ctx, candidate) <= maxWidth) {
      return candidate;
    }
  }

  return '…';
}

export function truncateWrappedLines(
  ctx: Pick<CanvasRenderingContext2D, 'measureText'>,
  lines: readonly WrappedLine[],
  maxLines: number,
  maxWidth: number,
): WrappedLine[] {
  if (maxLines <= 0) {
    return [];
  }
  if (lines.length <= maxLines) {
    return [...lines];
  }

  const sliced = lines.slice(0, maxLines).map((entry) => ({ ...entry }));
  const last = sliced[sliced.length - 1];
  if (last) {
    last.text = fitWithEllipsis(ctx, last.text, maxWidth);
    last.paragraphEnd = false;
  }

  return sliced;
}

export async function ensureArabicFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts) {
    return;
  }

  const fontSet = document.fonts;

  try {
    if (fontSet.ready) {
      await fontSet.ready;
    }

    if (typeof fontSet.load === 'function') {
      await Promise.allSettled([
        fontSet.load('400 40px "Amiri"', ARABIC_FONT_SAMPLE),
        fontSet.load('700 40px "Amiri"', ARABIC_FONT_SAMPLE),
        fontSet.load('400 28px "IBM Plex Sans Arabic"', ARABIC_FONT_SAMPLE),
        fontSet.load('600 28px "IBM Plex Sans Arabic"', ARABIC_FONT_SAMPLE),
        fontSet.load('700 42px "IBM Plex Sans Arabic"', ARABIC_FONT_SAMPLE),
      ]);
    }

    if (fontSet.ready) {
      await fontSet.ready;
    }
  } catch {
    // Gracefully continue with system fallback fonts if Font Loading API fails
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function drawBookmarkEmblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x + 3, y);
  ctx.lineTo(x + width - 3, y);
  ctx.arcTo(x + width, y, x + width, y + 3, 3);
  ctx.lineTo(x + width, y + height);
  ctx.lineTo(x + width / 2, y + height - width * 0.34);
  ctx.lineTo(x, y + height);
  ctx.lineTo(x, y + 3);
  ctx.arcTo(x, y, x + 3, y, 3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawCornerOrnaments(
  ctx: CanvasRenderingContext2D,
  left: number,
  top: number,
  right: number,
  bottom: number,
  color: string,
): void {
  const arm = 26;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';

  // Top-left
  ctx.beginPath();
  ctx.moveTo(left, top + arm);
  ctx.lineTo(left, top);
  ctx.lineTo(left + arm, top);
  ctx.stroke();

  // Top-right
  ctx.beginPath();
  ctx.moveTo(right - arm, top);
  ctx.lineTo(right, top);
  ctx.lineTo(right, top + arm);
  ctx.stroke();

  // Bottom-left
  ctx.beginPath();
  ctx.moveTo(left, bottom - arm);
  ctx.lineTo(left, bottom);
  ctx.lineTo(left + arm, bottom);
  ctx.stroke();

  // Bottom-right
  ctx.beginPath();
  ctx.moveTo(right - arm, bottom);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right, bottom - arm);
  ctx.stroke();

  ctx.restore();
}

function computeLinesHeight(
  lines: readonly WrappedLine[],
  lineHeight: number,
  paragraphGap: number,
): number {
  if (lines.length === 0) {
    return 0;
  }
  let total = lines.length * lineHeight;
  for (const line of lines) {
    if (line.paragraphEnd) {
      total += paragraphGap;
    }
  }
  return total;
}

function countFittingLines(
  lines: readonly WrappedLine[],
  availableHeight: number,
  lineHeight: number,
  paragraphGap: number,
): number {
  let used = 0;
  let count = 0;

  for (const line of lines) {
    const nextHeight = lineHeight + (line.paragraphEnd ? paragraphGap : 0);
    if (count > 0 && used + lineHeight > availableHeight) {
      break;
    }
    used += nextHeight;
    count += 1;
  }

  return Math.max(1, count);
}

export async function renderFaidaCardToCanvas(
  faida: Faida,
  options: RenderFaidaCardOptions = {},
): Promise<HTMLCanvasElement> {
  await ensureArabicFontsLoaded();

  const styleId: PngCardStyleId = options.style ?? 'classic';
  const palette = CARD_PALETTES[styleId];
  const includeComment = Boolean(
    (options.includeComment ?? true) && faida.comment?.trim(),
  );

  const canvas = options.canvas ?? document.createElement('canvas');
  canvas.width = PNG_CARD_WIDTH;
  canvas.height = PNG_CARD_MIN_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم إنشاء بطاقة الصورة حالياً');
  }

  ctx.direction = 'rtl';

  const outerMargin = 42;
  const innerMargin = 58;
  const horizontalPad = 100;
  const contentWidth = PNG_CARD_WIDTH - horizontalPad * 2;
  const rightX = PNG_CARD_WIDTH - horizontalPad;
  const leftX = horizontalPad;

  // Typography metrics (generous line-height so Arabic diacritics never clip)
  const titleFontSize = 42;
  const titleLineHeight = 72; // ~1.71x for vocalized headings
  const titleFont = `700 ${titleFontSize}px ${UI_FONT_FAMILY}`;

  const commentFontSize = 27;
  const commentLineHeight = 52; // ~1.93x
  const commentFont = `400 ${commentFontSize}px ${UI_FONT_FAMILY}`;
  const commentPadX = 32;
  const commentPadY = 26;
  const commentHeaderHeight = 40;
  const commentTextWidth = contentWidth - commentPadX * 2 - 10;

  const chipFont = `600 24px ${UI_FONT_FAMILY}`;
  const sourceBookFont = `600 25px ${UI_FONT_FAMILY}`;
  const sourceSubFont = `400 22px ${UI_FONT_FAMILY}`;
  const brandFont = `700 29px ${BOOK_FONT_FAMILY}`;
  const brandLabel = 'كُنّاشة الفوائد';

  // Pass 1: Measure layout blocks
  ctx.font = titleFont;
  const rawTitleLines = wrapCanvasText(ctx, faida.title, contentWidth);
  const titleLines = truncateWrappedLines(ctx, rawTitleLines, 4, contentWidth);

  let contentFontSize = 40;
  let contentLineHeight = Math.round(contentFontSize * 2.02); // 81px (within 1.95-2.1x)
  let contentParagraphGap = 24;
  let contentFont = `400 ${contentFontSize}px ${BOOK_FONT_FAMILY}`;

  ctx.font = contentFont;
  let contentLines = wrapCanvasText(ctx, faida.content, contentWidth);

  // Step down slightly for long notes so more Arabic text fits comfortably
  if (contentLines.length > 12) {
    contentFontSize = 36;
    contentLineHeight = Math.round(contentFontSize * 2.02); // 73px (2.03x)
    contentParagraphGap = 20;
    contentFont = `400 ${contentFontSize}px ${BOOK_FONT_FAMILY}`;
    ctx.font = contentFont;
    contentLines = wrapCanvasText(ctx, faida.content, contentWidth);
  }

  let commentLines: WrappedLine[] = [];
  if (includeComment && faida.comment) {
    ctx.font = commentFont;
    commentLines = truncateWrappedLines(
      ctx,
      wrapCanvasText(ctx, faida.comment, commentTextWidth),
      5,
      commentTextWidth,
    );
  }

  // Footer source measurement (reserve dynamic space on the left for brand signature)
  ctx.font = brandFont;
  const measuredBrandWidth = measureTextWidth(ctx, brandLabel);
  const brandReserveWidth = Math.max(240, Math.ceil(measuredBrandWidth) + 48);
  const sourceMaxWidth = Math.max(200, contentWidth - brandReserveWidth);
  const bookText = faida.book?.trim() ?? '';
  const secondaryMetaText = [faida.author?.trim(), faida.sourceRef?.trim()]
    .filter(Boolean)
    .join(' · ');

  ctx.font = sourceBookFont;
  const bookLines = bookText
    ? truncateWrappedLines(ctx, wrapCanvasText(ctx, bookText, sourceMaxWidth), 2, sourceMaxWidth)
    : [];
  ctx.font = sourceSubFont;
  const subMetaLines = secondaryMetaText
    ? truncateWrappedLines(
        ctx,
        wrapCanvasText(ctx, secondaryMetaText, sourceMaxWidth),
        2,
        sourceMaxWidth,
      )
    : [];

  const topPad = 94;
  const chipRowHeight = 52;
  const gapAfterChip = 36;
  const titleBlockHeight = Math.max(titleLineHeight, titleLines.length * titleLineHeight);
  const dividerBlockHeight = 46;
  const gapBeforeComment = commentLines.length > 0 ? 34 : 0;
  const commentBoxHeight =
    commentLines.length > 0
      ? commentPadY * 2 +
        commentHeaderHeight +
        computeLinesHeight(commentLines, commentLineHeight, 12)
      : 0;
  const gapBeforeFooter = 46;
  const sourceHeight = Math.max(
    52,
    bookLines.length * 38 + subMetaLines.length * 34 + (bookLines.length && subMetaLines.length ? 6 : 0),
  );
  const footerBlockHeight = 32 + sourceHeight; // divider + gap + source/brand
  const bottomPad = 88;

  const fixedChromeHeight =
    topPad +
    chipRowHeight +
    gapAfterChip +
    titleBlockHeight +
    dividerBlockHeight +
    gapBeforeComment +
    commentBoxHeight +
    gapBeforeFooter +
    footerBlockHeight +
    bottomPad;

  const maxContentHeight = Math.max(
    contentLineHeight * 3,
    PNG_CARD_MAX_HEIGHT - fixedChromeHeight,
  );

  let contentBlockHeight = computeLinesHeight(
    contentLines,
    contentLineHeight,
    contentParagraphGap,
  );

  if (contentBlockHeight > maxContentHeight) {
    ctx.font = contentFont;
    const maxFittingLines = countFittingLines(
      contentLines,
      maxContentHeight,
      contentLineHeight,
      contentParagraphGap,
    );
    contentLines = truncateWrappedLines(ctx, contentLines, maxFittingLines, contentWidth);
    contentBlockHeight = computeLinesHeight(
      contentLines,
      contentLineHeight,
      contentParagraphGap,
    );
  }

  const naturalHeight = fixedChromeHeight + contentBlockHeight;
  const finalHeight = Math.max(
    PNG_CARD_MIN_HEIGHT,
    Math.min(PNG_CARD_MAX_HEIGHT, Math.ceil(naturalHeight)),
  );

  // Pass 2: Resize canvas (resets state) and paint
  canvas.width = PNG_CARD_WIDTH;
  canvas.height = finalHeight;

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';

  // 1. Background and decorative double frame
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, PNG_CARD_WIDTH, finalHeight);

  drawRoundedRectPath(
    ctx,
    outerMargin,
    outerMargin,
    PNG_CARD_WIDTH - outerMargin * 2,
    finalHeight - outerMargin * 2,
    30,
  );
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.strokeStyle = palette.outerBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  drawRoundedRectPath(
    ctx,
    innerMargin,
    innerMargin,
    PNG_CARD_WIDTH - innerMargin * 2,
    finalHeight - innerMargin * 2,
    22,
  );
  ctx.strokeStyle = palette.innerBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  drawCornerOrnaments(
    ctx,
    innerMargin + 16,
    innerMargin + 16,
    PNG_CARD_WIDTH - innerMargin - 16,
    finalHeight - innerMargin - 16,
    palette.cornerAccent,
  );

  // 2. Top Header: Category chip (RTL start/right) + subtle bookmark ornament (left)
  let cursorY = topPad;

  ctx.font = chipFont;
  const chipLabel = faida.category;
  const chipTextWidth = measureTextWidth(ctx, chipLabel);
  const chipPadX = 28;
  const chipHeight = 48;
  const chipWidth = chipTextWidth + chipPadX * 2;
  const chipX = rightX - chipWidth;

  drawRoundedRectPath(ctx, chipX, cursorY, chipWidth, chipHeight, chipHeight / 2);
  ctx.fillStyle = palette.chipBg;
  ctx.fill();
  ctx.strokeStyle = palette.chipBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = palette.chipText;
  ctx.fillText(chipLabel, rightX - chipPadX, cursorY + 32);

  drawBookmarkEmblem(ctx, leftX, cursorY + 8, 22, 30, palette.bronze);

  cursorY += chipRowHeight + gapAfterChip;

  // 3. Title
  ctx.font = titleFont;
  ctx.fillStyle = palette.ink;
  const titleBaselineOffset = Math.round(titleFontSize * 1.05);
  for (const line of titleLines) {
    ctx.fillText(line.text, rightX, cursorY + titleBaselineOffset);
    cursorY += titleLineHeight;
  }

  // 4. Decorative divider
  const dividerY = cursorY + 18;
  ctx.fillStyle = palette.divider;
  ctx.fillRect(leftX, dividerY, contentWidth, 1.5);
  ctx.fillStyle = palette.bronze;
  ctx.fillRect(rightX - 96, dividerY - 1, 96, 3.5);

  cursorY += dividerBlockHeight;

  // 5. Main Faida Content (Amiri with generous vertical room for diacritics)
  ctx.font = contentFont;
  ctx.fillStyle = palette.ink;
  const contentBaselineOffset = Math.round(contentFontSize * 1.25);

  for (const line of contentLines) {
    ctx.fillText(line.text, rightX, cursorY + contentBaselineOffset);
    cursorY += contentLineHeight;
    if (line.paragraphEnd) {
      cursorY += contentParagraphGap;
    }
  }

  // 6. Optional Personal Comment Block («تعليقي»)
  if (commentLines.length > 0) {
    cursorY += gapBeforeComment;

    drawRoundedRectPath(ctx, leftX, cursorY, contentWidth, commentBoxHeight, 20);
    ctx.fillStyle = palette.commentBg;
    ctx.fill();

    // Accent bar on RTL start (right) edge
    drawRoundedRectPath(ctx, rightX - 7, cursorY + 14, 7, commentBoxHeight - 28, 3.5);
    ctx.fillStyle = palette.commentBar;
    ctx.fill();

    let commentY = cursorY + commentPadY;
    ctx.font = `700 22px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = palette.commentLabel;
    ctx.fillText('تعليقي', rightX - commentPadX, commentY + 24);
    commentY += commentHeaderHeight;

    ctx.font = commentFont;
    ctx.fillStyle = palette.ink;
    for (const line of commentLines) {
      ctx.fillText(line.text, rightX - commentPadX, commentY + 32);
      commentY += commentLineHeight;
      if (line.paragraphEnd) {
        commentY += 12;
      }
    }

    cursorY += commentBoxHeight;
  }

  // 7. Footer anchored toward the bottom of the card
  const footerStartY = Math.max(
    cursorY + gapBeforeFooter,
    finalHeight - bottomPad - footerBlockHeight,
  );

  ctx.fillStyle = palette.divider;
  ctx.fillRect(leftX, footerStartY, contentWidth, 1.5);

  let sourceY = footerStartY + 32;
  if (bookLines.length > 0) {
    ctx.font = sourceBookFont;
    ctx.fillStyle = palette.ink;
    for (const line of bookLines) {
      ctx.fillText(line.text, rightX, sourceY + 26);
      sourceY += 38;
    }
    if (subMetaLines.length > 0) {
      sourceY += 6;
    }
  }

  if (subMetaLines.length > 0) {
    ctx.font = sourceSubFont;
    ctx.fillStyle = palette.muted;
    for (const line of subMetaLines) {
      ctx.fillText(line.text, rightX, sourceY + 23);
      sourceY += 34;
    }
  } else if (bookLines.length === 0) {
    ctx.font = sourceSubFont;
    ctx.fillStyle = palette.faint;
    ctx.fillText('فائدة علمية محفوظة', rightX, sourceY + 24);
  }

  // Brand signature on RTL end (left side), rendered with right-aligned anchor to keep RTL alignment
  ctx.font = brandFont;
  const brandWidth = measureTextWidth(ctx, brandLabel);
  const brandBaselineY = footerStartY + 32 + Math.max(28, Math.round(sourceHeight * 0.56));
  ctx.fillStyle = palette.bronze;
  ctx.fillText(brandLabel, leftX + brandWidth + 24, brandBaselineY);
  drawBookmarkEmblem(ctx, leftX, brandBaselineY - 22, 14, 20, palette.accent);

  return canvas;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('تعذّر تحويل البطاقة إلى صورة PNG — يرجى المحاولة مجدداً'));
      return;
    }

    try {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('تعذّر تحويل البطاقة إلى صورة PNG — يرجى المحاولة مجدداً'));
          return;
        }
        resolve(blob);
      }, 'image/png');
    } catch {
      reject(new Error('تعذّر تحويل البطاقة إلى صورة PNG — يرجى المحاولة مجدداً'));
    }
  });
}
