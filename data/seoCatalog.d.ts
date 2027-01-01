export type ToolSlug =
  | 'loudness-checker'
  | 'mix-check'
  | 'bpm-key-finder'
  | 'remove-noise'
  | 'release-checklist';

export interface SeoMetaEntry {
  id?: ToolSlug;
  slug?: string;
  shortTitle?: string;
  path: string;
  title: string;
  ogTitle: string;
  description: string;
  promise: string;
  badge: string;
  ogImage: string;
  ogImageAlt: string;
  ogType: 'website' | 'article';
  coverAsset: string;
  category?: string;
  publishedDate?: string;
  author?: string;
}

export declare const SITE_BRAND: string;
export declare const DEFAULT_ORIGIN: string;
export declare const TOOL_SEO_LIST: Array<SeoMetaEntry & { id: ToolSlug; shortTitle: string; category: string }>;
export declare const BLOG_SEO_LIST: Array<SeoMetaEntry & { slug: string; publishedDate: string; author: string }>;
export declare const CORE_SEO_PAGES: Record<string, SeoMetaEntry>;
export declare function normalizeSeoPath(rawPath: string): string;
export declare function getSeoMetaForPath(rawPath: string): SeoMetaEntry;
export declare function getAllOgCardSpecs(): SeoMetaEntry[];
