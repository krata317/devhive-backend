import type { SourceKind } from '@prisma/client';
import { feedAdapters } from './sources/feeds.js';
import { eventAdapters } from './sources/events.js';
import { trendingAdapters } from './sources/trending.js';
import { youtubeAdapters } from './sources/youtube.js';
import type { SourceAdapter } from './types.js';

/** Every source, in one list. Tabs and sections are declared in `sections.ts`. */
export const allAdapters: SourceAdapter[] = [
  ...feedAdapters,
  ...eventAdapters,
  ...trendingAdapters,
  ...youtubeAdapters,
];

export const adaptersForKind = (kind: SourceKind): SourceAdapter[] =>
  allAdapters.filter((adapter) => adapter.kind === kind);

export const adapterByKey = (key: string): SourceAdapter | undefined =>
  allAdapters.find((adapter) => adapter.key === key);
