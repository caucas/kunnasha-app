# GEMINI.md — كُنّاشة الفوائد (Kunnashat al-Fawaid)

## 1. Project Overview
**كُنّاشة الفوائد** is a personal, mobile-first Arabic PWA knowledge base for collecting, searching, organizing, and exporting study notes (فوائد) from books, lectures, and articles.

### Core Product Boundaries
- **Language:** 100% Arabic UI and content (`lang="ar" dir="rtl"`). Never leak English labels, placeholders, or error messages into the UI.
- **No Spaced Repetition (SRS):** Do NOT add SRS scheduling, review queues, ease factors, or quiz tabs. Soft resurfacing is handled solely via the daily «فائدة اليوم» card on the Home screen.
- **No Photo Storage:** Book page photos are used strictly as transient input for AI text extraction and are NEVER uploaded to GitHub or stored persistently.
- **Dual Repo Architecture:** App code lives in `kunnasha-app` (deployed on Vercel). User data lives in a separate private GitHub repo (`kunnasha-data`) as `fawaid/<id>.md` + `index.json`.

---

## 2. Tech Stack & Tooling
- **Package Manager:** `pnpm`
- **Frontend:** React 19, TypeScript (`strict: true`), Vite, Tailwind CSS
- **Icons:** `lucide-react` (mirror directional icons in RTL where semantically needed)
- **Local Database:** Dexie.js (IndexedDB) for offline-first reading, instant search, and pending-sync queue
- **Backend:** Vercel Serverless Functions in `/api` (TypeScript)
- **Cloud Sync:** GitHub REST / Git Data API (atomic single-commit updates for `.md` + `index.json`)
- **AI Extraction:** Google Gemini API (`@google/genai`) with Structured Outputs (JSON Schema)
- **Testing:** Vitest + `@testing-library/react` + `@testing-library/user-event` + `fake-indexeddb`
- **PWA:** `vite-plugin-pwa`

---

## 3. Strict RTL & Arabic Typography Rules
1. **Document Root:** `index.html` must set `<html lang="ar" dir="rtl">`.
2. **Logical CSS Only:** NEVER use physical directional Tailwind utilities (`ml-*`, `mr-*`, `pl-*`, `pr-*`, `left-*`, `right-*`, `text-left`, `text-right`, `rounded-l-*`, `rounded-r-*`, `border-l`, `border-r`). ALWAYS use logical equivalents (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`, `rounded-s-*`, `rounded-e-*`, `border-s`, `border-e`).
3. **Typography Pairing:**
   - **UI Font:** `IBM Plex Sans Arabic` (navigation, buttons, labels, metadata, chips).
   - **Book / Content Font:** `Amiri` (body of each فائدة, quote preview, «فائدة اليوم», exported PNG/PDF). Use generous line-height (`leading-loose` / `1.9–2.1`) so full Arabic diacritics (تشكيل) never clip or collide vertically.
4. **Mobile Ergonomics (`390×844` baseline):**
   - All `<input>`, `<textarea>`, and `<select>` elements must be at least `16px` (`text-base`) to prevent automatic iOS Safari zoom.
   - Respect `env(safe-area-inset-bottom)` on the bottom tab bar and modals/sheets.
   - Lock background scroll cleanly when sheets/modals are open.
5. **Theming:** Light (warm paper/parchment neutral) and Dark (deep charcoal/ink, easy on the eyes at night) themes via CSS variables + `class="dark"` on `<html>`. Include an inline script in `index.html` to apply saved theme before first paint (zero FOUC).

---

## 4. Domain Data Model (`src/types/faida.ts`)
Categories are fixed and closed:
```ts
export const CATEGORIES = [
  'نحو',
  'صرف',
  'فقه',
  'عقيدة',
  'تفسير',
  'حديث',
  'لغة',
  'متفرقات',
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface Faida {
  id: string;            // e.g. "f_20261231_k9m2"
  title: string;         // Concise Arabic title
  content: string;       // Main study note (supports diacritics & basic markdown)
  comment?: string;      // Optional personal note
  category: Category;
  book?: string;         // Source book / lecture / article name
  author?: string;       // Author / scholar name
  sourceRef?: string;    // Volume / page / lesson number (e.g. "ج 2 ص 45")
  tags: string[];        // Normalized Arabic tags without '#'
  favorite: boolean;
  createdAt: string;     // ISO 8601 UTC
  updatedAt: string;     // ISO 8601 UTC
}
```

---

## 5. Smart Arabic Search Rules (`src/lib/arabic.ts`)
Search MUST run locally against IndexedDB/in-memory records with zero network latency:
- **Strip:** Arabic diacritics (`\u064B-\u065F`, `\u0670`, `\u06D6-\u06ED`) and Tatweel (`\u0640`).
- **Normalize:**
  - `أ`, `إ`, `آ`, `ٱ` -> `ا`
  - `ة` -> `ه`
  - `ى` -> `ي`
  - `ؤ` -> `و`, `ئ` -> `ي` (optional toggle or standard folded match; document exact mapping in unit tests)
- **Safe Highlighting:** Build an index map from each normalized character back to its original character span (including trailing diacritics). Highlighting `<mark>` MUST wrap complete original character+diacritic clusters so Arabic shaping/ligatures and tashkeel never break.

---

## 6. Security & API Rules
- NEVER expose `GITHUB_TOKEN`, `GEMINI_API_KEY`, or `APP_PASSCODE` to client code (`VITE_*` variables must NEVER hold secrets).
- Every `/api/*` endpoint except `/api/auth/login` must verify the signed `HttpOnly; SameSite=Lax; Secure` session cookie.
- `/api/extract` must validate payload size (reject > 4 MB base64 images) and return strict schema-validated JSON matching `ExtractedFaidaDraft`.
- All GitHub writes must be atomic (single commit modifying both `fawaid/<id>.md` and `index.json`) via Git Data API, with conflict retry on `422` ref mismatch.

---

## 7. Export Rules (Stage 5)
- **PNG Card:** Render via native **HTML5 Canvas 2D API** (NOT `html2canvas`) after `document.fonts.ready` so Arabic ligatures and full tashkeel render crisply on mobile devices.
- **Markdown:** Valid Obsidian note with YAML frontmatter (single `.md` or ZIP archive for bulk export).
- **Anki:** UTF-8 (with BOM) tab-separated `.tsv` (`Front\tBack\tTags`) with HTML line breaks `<br>` where needed.
- **PDF:** Clean Arabic RTL print stylesheet (`@media print`) or dedicated print view with proper Amiri typography and source footer.

---

## 8. Engineering & Verification Workflow
1. **Branching:** Always create a dedicated branch per stage: `feat/stage-<n>-<short-name>`. Never commit directly to `main`.
2. **Plan First:** Before modifying code on a new stage, present a concise implementation plan and wait for confirmation if anything in the spec is ambiguous.
3. **Required Checks Before Finishing Any Stage:**
   - `pnpm typecheck` (0 errors)
   - `pnpm lint` (0 errors, 0 warnings)
   - `pnpm test` (all unit & integration tests passing, deterministic dates/timezones)
   - `pnpm build` (clean production bundle)
4. **Mobile Visual Verification:** Verify layout in headless/desktop Chrome at `390×844` in both Light and Dark themes: zero horizontal overflow, clean RTL alignment, readable tashkeel, zero console errors.
5. **Scope Discipline:** Keep PRs focused strictly on the current stage ticket. Do not prematurely implement future stages.
