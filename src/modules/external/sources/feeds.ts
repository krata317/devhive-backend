import type { SourceKind } from '@prisma/client';
import { safeFetch } from '../../../lib/ssrf.js';
import { parseFeed, sliceFeedXml } from '../feed.js';
import type { RawExternalItem, SourceAdapter } from '../types.js';

export interface FeedSourceConfig {
  key: string;
  name: string;
  kind: SourceKind;
  section: string;
  url: string;
  /**
   * Stop reading after this many entries. Feeds can be enormous (CISA, arXiv), and only the
   * newest slice can ever survive the section cap.
   */
  maxItems?: number;
  /** Podcast feeds need a publisher label and newest-first ordering. */
  podcast?: boolean;
}

const DEFAULT_MAX_ITEMS = 40;
const PODCAST_MAX_ITEMS = 20;

const createFeedAdapter = (config: FeedSourceConfig): SourceAdapter => ({
  key: config.key,
  name: config.name,
  kind: config.kind,
  section: config.section,
  url: config.url,

  async fetchItems(): Promise<RawExternalItem[]> {
    const maxItems = config.maxItems ?? (config.podcast ? PODCAST_MAX_ITEMS : DEFAULT_MAX_ITEMS);

    const response = await safeFetch(config.url, {
      timeoutMs: 20_000,
      maxBytes: 4 * 1024 * 1024,
      stopAfterItems: maxItems,
    });
    if (response.status !== 200) {
      throw new Error(`${config.name} responded with HTTP ${response.status}`);
    }

    const parsed = parseFeed(sliceFeedXml(response.body, maxItems), config.key);
    if (!config.podcast) return parsed.items;

    const publisher = parsed.title ?? config.name;
    return parsed.items
      .sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0))
      .slice(0, maxItems)
      .map((item) => ({
        ...item,
        author: item.author ?? publisher,
        metadata: { ...item.metadata, platform: 'podcast', publisher },
      }));
  },
});

/**
 * Every plain RSS/Atom source, grouped by tab and section. Special adapters (events, JSON APIs,
 * YouTube) live beside this file and reference the same tab and section keys.
 */
export const FEED_SOURCES: FeedSourceConfig[] = [
  /* ------------------------------------------------------------- Discover */

  {
    key: 'podcast-changelog',
    name: 'The Changelog',
    kind: 'DISCOVER',
    section: 'podcasts',
    url: 'https://changelog.com/podcast/feed',
    podcast: true,
  },
  {
    key: 'podcast-sedaily',
    name: 'Software Engineering Daily',
    kind: 'DISCOVER',
    section: 'podcasts',
    url: 'https://softwareengineeringdaily.com/feed/',
    podcast: true,
  },
  {
    key: 'podcast-seradio',
    name: 'Software Engineering Radio',
    kind: 'DISCOVER',
    section: 'podcasts',
    url: 'https://rss.libsyn.com/shows/21070/destinations/23379.xml',
    podcast: true,
  },
  {
    key: 'podcast-infoq',
    name: 'InfoQ',
    kind: 'DISCOVER',
    section: 'podcasts',
    url: 'https://feed.infoq.com/',
    podcast: true,
  },
  {
    key: 'podcast-freecodecamp',
    name: 'freeCodeCamp Podcast',
    kind: 'DISCOVER',
    section: 'podcasts',
    url: 'https://freecodecamp.libsyn.com/rss',
    podcast: true,
  },
  {
    key: 'podcast-syntax',
    name: 'Syntax',
    kind: 'DISCOVER',
    section: 'podcasts',
    url: 'https://feed.syntax.fm/rss',
    podcast: true,
  },

  /* ----------------------------------------------------------- Technology */

  {
    key: 'theverge',
    name: 'The Verge',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://www.theverge.com/rss/index.xml',
  },
  {
    key: 'techcrunch',
    name: 'TechCrunch',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://techcrunch.com/feed/',
  },
  {
    key: 'theregister',
    name: 'The Register',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://www.theregister.com/headlines.atom',
  },
  {
    key: 'arstechnica',
    name: 'Ars Technica',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
  },
  {
    key: 'mittr',
    name: 'MIT Technology Review',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://www.technologyreview.com/feed/',
  },
  {
    key: 'ieeespectrum',
    name: 'IEEE Spectrum',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://spectrum.ieee.org/feeds/feed.rss',
  },
  {
    key: '404media',
    name: '404 Media',
    kind: 'TECHNOLOGY',
    section: 'news',
    url: 'https://404media.co/rss/',
  },

  {
    key: 'hackernews',
    name: 'Hacker News',
    kind: 'TECHNOLOGY',
    section: 'communities',
    url: 'https://news.ycombinator.com/rss',
  },
  {
    key: 'lobsters',
    name: 'Lobsters',
    kind: 'TECHNOLOGY',
    section: 'communities',
    url: 'https://lobste.rs/rss',
  },
  {
    key: 'thenewstack',
    name: 'The New Stack',
    kind: 'TECHNOLOGY',
    section: 'communities',
    url: 'https://thenewstack.io/feed/',
  },
  {
    key: 'stackoverflow',
    name: 'Stack Overflow Blog',
    kind: 'TECHNOLOGY',
    section: 'communities',
    url: 'https://stackoverflow.blog/feed/',
  },

  {
    key: 'googlenews-in',
    name: 'Google News India',
    kind: 'TECHNOLOGY',
    section: 'indian-tech',
    url: 'https://news.google.com/rss/search?q=technology&hl=en-IN&gl=IN&ceid=IN:en',
  },
  {
    key: 'inc42',
    name: 'Inc42',
    kind: 'TECHNOLOGY',
    section: 'indian-tech',
    url: 'https://inc42.com/feed/',
  },
  {
    key: 'yourstory',
    name: 'YourStory',
    kind: 'TECHNOLOGY',
    section: 'indian-tech',
    url: 'https://yourstory.com/feed',
  },
  {
    key: 'entrackr',
    name: 'Entrackr',
    kind: 'TECHNOLOGY',
    section: 'indian-tech',
    url: 'https://entrackr.com/rss',
  },

  /* ---------------------------------------------------------- Development */

  {
    key: 'martinfowler',
    name: 'Martin Fowler',
    kind: 'DEVELOPMENT',
    section: 'architecture',
    url: 'https://martinfowler.com/feed.atom',
  },
  {
    key: 'pragmaticengineer',
    name: 'The Pragmatic Engineer',
    kind: 'DEVELOPMENT',
    section: 'architecture',
    url: 'https://newsletter.pragmaticengineer.com/feed',
  },
  {
    key: 'netflixtech',
    name: 'Netflix TechBlog',
    kind: 'DEVELOPMENT',
    section: 'architecture',
    url: 'https://netflixtechblog.com/feed',
  },

  {
    key: 'cloudflare',
    name: 'Cloudflare Blog',
    kind: 'DEVELOPMENT',
    section: 'platforms',
    url: 'https://blog.cloudflare.com/rss/',
  },
  {
    key: 'googlecloud',
    name: 'Google Cloud Blog',
    kind: 'DEVELOPMENT',
    section: 'platforms',
    url: 'https://cloudblog.withgoogle.com/rss/',
  },
  {
    key: 'aws',
    name: "AWS What's New",
    kind: 'DEVELOPMENT',
    section: 'platforms',
    url: 'https://aws.amazon.com/new/feed/',
  },
  {
    key: 'msdevblogs',
    name: 'Microsoft DevBlogs',
    kind: 'DEVELOPMENT',
    section: 'platforms',
    url: 'https://devblogs.microsoft.com/feed/',
  },
  {
    key: 'googledev',
    name: 'Google Developers Blog',
    kind: 'DEVELOPMENT',
    section: 'platforms',
    url: 'https://developers.googleblog.com/feeds/posts/default/',
  },
  {
    key: 'nvidia',
    name: 'NVIDIA Developer Blog',
    kind: 'DEVELOPMENT',
    section: 'platforms',
    url: 'https://developer.nvidia.com/blog/feed/',
  },

  {
    key: 'openai',
    name: 'OpenAI News',
    kind: 'DEVELOPMENT',
    section: 'ai-engineering',
    url: 'https://openai.com/news/rss.xml',
  },
  {
    key: 'huggingface-blog',
    name: 'Hugging Face Blog',
    kind: 'DEVELOPMENT',
    section: 'ai-engineering',
    url: 'https://huggingface.co/blog/feed.xml',
  },
  {
    key: 'simonwillison',
    name: "Simon Willison's Weblog",
    kind: 'DEVELOPMENT',
    section: 'ai-engineering',
    url: 'https://simonwillison.net/atom/everything/',
  },
  {
    key: 'aws-ml',
    name: 'AWS Machine Learning Blog',
    kind: 'DEVELOPMENT',
    section: 'ai-engineering',
    url: 'https://aws.amazon.com/blogs/machine-learning/feed/',
  },

  {
    key: 'deepmind',
    name: 'Google DeepMind',
    kind: 'DEVELOPMENT',
    section: 'research-labs',
    url: 'https://deepmind.google/blog/rss.xml',
  },
  {
    key: 'googleresearch',
    name: 'Google Research',
    kind: 'DEVELOPMENT',
    section: 'research-labs',
    url: 'https://research.google/blog/rss/',
  },
  {
    key: 'msresearch',
    name: 'Microsoft Research',
    kind: 'DEVELOPMENT',
    section: 'research-labs',
    url: 'https://www.microsoft.com/en-us/research/feed/',
  },
  {
    key: 'appleml',
    name: 'Apple Machine Learning Research',
    kind: 'DEVELOPMENT',
    section: 'research-labs',
    url: 'https://machinelearning.apple.com/rss.xml',
  },
  {
    key: 'bair',
    name: 'BAIR',
    kind: 'DEVELOPMENT',
    section: 'research-labs',
    url: 'https://bair.berkeley.edu/blog/feed.xml',
  },
  {
    key: 'thegradient',
    name: 'The Gradient',
    kind: 'DEVELOPMENT',
    section: 'research-labs',
    url: 'https://thegradient.pub/rss/',
  },

  {
    key: 'arxiv',
    name: 'arXiv AI/ML/NLP/CV',
    kind: 'DEVELOPMENT',
    section: 'papers',
    url: 'https://rss.arxiv.org/rss/cs.AI+cs.LG+cs.CL+cs.CV',
    maxItems: 60,
  },

  /* -------------------------------------------------------- Cybersecurity */

  {
    key: 'bleepingcomputer',
    name: 'BleepingComputer',
    kind: 'CYBERSECURITY',
    section: 'news',
    url: 'https://www.bleepingcomputer.com/feed/',
  },
  {
    key: 'thehackernews',
    name: 'The Hacker News',
    kind: 'CYBERSECURITY',
    section: 'news',
    url: 'https://feeds.feedburner.com/TheHackersNews',
  },
  {
    key: 'krebs',
    name: 'Krebs on Security',
    kind: 'CYBERSECURITY',
    section: 'news',
    url: 'https://krebsonsecurity.com/feed/',
  },

  {
    key: 'talos',
    name: 'Cisco Talos',
    kind: 'CYBERSECURITY',
    section: 'threat-intel',
    url: 'https://blog.talosintelligence.com/rss/',
  },
  {
    key: 'unit42',
    name: 'Palo Alto Unit 42',
    kind: 'CYBERSECURITY',
    section: 'threat-intel',
    url: 'https://unit42.paloaltonetworks.com/feed/',
  },
  {
    key: 'projectzero',
    name: 'Google Project Zero',
    kind: 'CYBERSECURITY',
    section: 'threat-intel',
    url: 'https://googleprojectzero.blogspot.com/feeds/posts/default',
  },
  {
    key: 'sans-isc',
    name: 'SANS Internet Storm Center',
    kind: 'CYBERSECURITY',
    section: 'threat-intel',
    url: 'https://isc.sans.edu/rssfeed_full.xml',
  },

  {
    key: 'cisa',
    name: 'CISA Advisories',
    kind: 'CYBERSECURITY',
    section: 'advisories',
    url: 'https://www.cisa.gov/cybersecurity-advisories/all.xml',
  },
  {
    key: 'certcc',
    name: 'CERT/CC Vulnerability Notes',
    kind: 'CYBERSECURITY',
    section: 'advisories',
    url: 'https://www.kb.cert.org/vuls/atomfeed/',
  },
];

export const feedAdapters: SourceAdapter[] = FEED_SOURCES.map(createFeedAdapter);
