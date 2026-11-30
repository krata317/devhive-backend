import { env } from '../../../config/env.js';
import { mapWithConcurrency } from '../../../lib/concurrency.js';
import { safeFetch } from '../../../lib/ssrf.js';
import {
  parseDate,
  safeUrl,
  stripHtml,
  truncate,
  type RawExternalItem,
  type SourceAdapter,
} from '../types.js';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Minimum length for a video to be considered a talk or tutorial rather than a clip. */
const MIN_VIDEO_SECONDS = 5 * 60;

/**
 * The trending chart is per country, so the same feed is requested for several regions and the
 * results are merged. `videos.list` accepts at most 50 results per call.
 */
const REGIONS = ['US', 'IN', 'GB', 'CA', 'AU', 'SG'] as const;
const MAX_RESULTS = 50;
const MAX_MERGED_ITEMS = 120;

/** Parses an ISO-8601 duration such as PT1H2M10S into seconds. */
export const parseIsoDuration = (value: unknown): number | null => {
  if (typeof value !== 'string') return null;
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(value.trim());
  if (!match) return null;

  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  const total = days * 86_400 + hours * 3_600 + minutes * 60 + seconds;

  return Number.isFinite(total) ? total : null;
};

const toItem = (entry: unknown): RawExternalItem | null => {
  if (!isRecord(entry)) return null;
  const id = typeof entry.id === 'string' ? entry.id : null;
  const snippet = isRecord(entry.snippet) ? entry.snippet : null;
  if (!id || !snippet) return null;

  const title = typeof snippet.title === 'string' ? snippet.title : null;
  if (!title) return null;

  const contentDetails = isRecord(entry.contentDetails) ? entry.contentDetails : null;
  const durationSeconds = parseIsoDuration(contentDetails?.duration);
  // Short clips are excluded by length rather than by a tag, which the API does not reliably
  // provide. Unknown durations are dropped so the rule is never bypassed.
  if (durationSeconds === null || durationSeconds < MIN_VIDEO_SECONDS) return null;

  const thumbnails = isRecord(snippet.thumbnails) ? snippet.thumbnails : null;
  const high = thumbnails && isRecord(thumbnails.high) ? thumbnails.high : null;
  const medium = thumbnails && isRecord(thumbnails.medium) ? thumbnails.medium : null;
  const thumbnail =
    (high && typeof high.url === 'string' ? high.url : null) ??
    (medium && typeof medium.url === 'string' ? medium.url : null);

  const statistics = isRecord(entry.statistics) ? entry.statistics : {};

  return {
    externalId: `youtube:${id}`,
    title: truncate(stripHtml(title), 300),
    url: `https://www.youtube.com/watch?v=${id}`,
    summary:
      typeof snippet.description === 'string'
        ? truncate(stripHtml(snippet.description), 400) || null
        : null,
    imageUrl: thumbnail ? safeUrl(thumbnail) : null,
    author: typeof snippet.channelTitle === 'string' ? snippet.channelTitle : null,
    publishedAt: parseDate(snippet.publishedAt),
    metadata: {
      platform: 'youtube',
      durationSeconds,
      tags: asArray(snippet.tags).filter((tag): tag is string => typeof tag === 'string'),
      views: statistics.viewCount ? Number(statistics.viewCount) : null,
      likes: statistics.likeCount ? Number(statistics.likeCount) : null,
      comments: statistics.commentCount ? Number(statistics.commentCount) : null,
    },
  };
};

const fetchRegion = async (region: string): Promise<RawExternalItem[]> => {
  const endpoint = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&chart=mostPopular&videoCategoryId=28&regionCode=${region}&maxResults=${MAX_RESULTS}&key=${encodeURIComponent(
    env.YOUTUBE_API_KEY ?? '',
  )}`;

  const response = await safeFetch(endpoint, { timeoutMs: 20_000, maxBytes: 4 * 1024 * 1024 });
  if (response.status !== 200) {
    throw new Error(`YouTube (${region}) responded with HTTP ${response.status}`);
  }

  const payload = JSON.parse(response.body) as unknown;
  if (!isRecord(payload)) throw new Error(`YouTube (${region}) response is not an object`);

  return asArray(payload.items).flatMap<RawExternalItem>((entry) => {
    const item = toItem(entry);
    return item ? [item] : [];
  });
};

const youtubeAdapter: SourceAdapter = {
  key: 'youtube',
  name: 'YouTube',
  kind: 'DISCOVER',
  section: 'youtube',
  url: 'https://www.googleapis.com/youtube/v3/videos',
  async fetchItems(): Promise<RawExternalItem[]> {
    if (!env.YOUTUBE_API_KEY) {
      throw new Error('YOUTUBE_API_KEY is not configured');
    }

    // A region can be missing from the chart (or throttled) without the section being wrong, so
    // each region is settled independently and the section only fails when every one of them did.
    const settled = await mapWithConcurrency(REGIONS, 3, async (region) => {
      try {
        return { items: await fetchRegion(region), error: null };
      } catch (error) {
        return { items: [], error: error instanceof Error ? error.message : 'unknown error' };
      }
    });

    const failures = settled.filter((result) => result.error !== null);
    if (failures.length === settled.length) {
      throw new Error(`Every region failed: ${failures.map((result) => result.error).join('; ')}`);
    }

    // One list across every region: duplicates collapse by video id, and the newest videos win.
    const merged = new Map<string, RawExternalItem>();
    for (const result of settled) {
      for (const item of result.items) {
        if (!merged.has(item.externalId)) merged.set(item.externalId, item);
      }
    }

    return [...merged.values()]
      .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
      .slice(0, MAX_MERGED_ITEMS);
  },
};

export const youtubeAdapters: SourceAdapter[] = [youtubeAdapter];
