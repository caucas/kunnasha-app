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
  id: string; // e.g. "f_20261231_k9m2"
  title: string; // Concise Arabic title
  content: string; // Main study note (supports diacritics & basic markdown)
  comment?: string; // Optional personal note
  category: Category;
  book?: string; // Source book / lecture / article name
  author?: string; // Author / scholar name
  sourceRef?: string; // Volume / page / lesson number (e.g. "ج 2 ص 45")
  tags: string[]; // Normalized Arabic tags without '#'
  favorite: boolean;
  createdAt: string; // ISO 8601 UTC
  updatedAt: string; // ISO 8601 UTC
}
