/**
 * The four tabs. This list, and the tab definitions below, are the only place the hierarchy is
 * declared: the database stores a plain string, so adding a tab is a change to this file rather
 * than a migration. Sections follow the same rule — they are validated here, not by the schema.
 */
export const SOURCE_KINDS = ['DISCOVER', 'TECHNOLOGY', 'DEVELOPMENT', 'SECURITY'] as const;

export type SourceKind = (typeof SOURCE_KINDS)[number];

/**
 * How a section is rendered. Everything else about a section — fetching, ordering, pruning —
 * is identical, so the presentation is the only thing the client needs to pick a card.
 */
export type SectionPresentation =
  'article' | 'event' | 'repository' | 'model' | 'paper' | 'podcast' | 'video';

export interface SectionDefinition {
  key: string;
  label: string;
  description: string;
  presentation: SectionPresentation;
}

export interface TabDefinition {
  kind: SourceKind;
  slug: string;
  label: string;
  description: string;
  /** Maximum items kept per section in this tab. */
  limit: number;
  /** Items previewed per section on the tab page, before the reader opens the section. */
  preview: number;
  sections: SectionDefinition[];
}

/**
 * The single source of truth for the content hierarchy. Sources reference a tab and section by
 * key, the API serves these definitions, and the client renders from them. Adding a section means
 * adding an entry here and one or more sources that write into it.
 */
export const TABS: TabDefinition[] = [
  {
    kind: 'DISCOVER',
    slug: 'discover',
    label: 'Discover',
    description: 'Hackathons, contests, open source and the shows worth your commute.',
    limit: 30,
    // Four per section: with events two-up, that is two tidy rows before "View more".
    preview: 4,
    sections: [
      {
        key: 'hackathons',
        label: 'Hackathons',
        description: 'Weekend builds, online jams and open challenges.',
        presentation: 'event',
      },
      {
        key: 'contests',
        label: 'Coding Contests',
        description: 'Timed rounds on LeetCode, CodeChef and Codeforces.',
        presentation: 'event',
      },
      {
        key: 'ctf',
        label: 'CTF',
        description: 'Security competitions from around the world.',
        presentation: 'event',
      },
      {
        key: 'youtube',
        label: 'YouTube',
        description: 'What developers are watching this week.',
        presentation: 'video',
      },
      {
        key: 'open-source',
        label: 'Open Source Trends',
        description: 'Projects people are starring.',
        presentation: 'repository',
      },
      {
        key: 'hugging-face',
        label: 'Hugging Face',
        description: 'Models and datasets people keep reaching for.',
        presentation: 'model',
      },
      {
        key: 'podcasts',
        label: 'Podcasts',
        description: 'Long conversations with the people behind the tools.',
        presentation: 'podcast',
      },
    ],
  },
  {
    kind: 'TECHNOLOGY',
    slug: 'technology',
    label: 'Technology',
    description: "The industry as it's being reported, and the people talking about it.",
    limit: 60,
    preview: 6,
    sections: [
      {
        key: 'news',
        label: 'News',
        description: "The industry, as it's being reported.",
        presentation: 'article',
      },
      {
        key: 'communities',
        label: 'Communities',
        description: 'Where developers talk shop.',
        presentation: 'article',
      },
      {
        key: 'indian-tech',
        label: 'Indian Tech',
        description: 'The Indian technology and startup press.',
        presentation: 'article',
      },
    ],
  },
  {
    kind: 'DEVELOPMENT',
    slug: 'development',
    label: 'Development',
    description: 'How systems are built, and what the people building them are learning.',
    limit: 60,
    preview: 5,
    sections: [
      {
        key: 'architecture',
        label: 'Software Architecture',
        description: 'How systems get designed, and why.',
        presentation: 'article',
      },
      {
        key: 'platforms',
        label: 'Developer Platforms',
        description: 'Releases and guidance from the platforms you build on.',
        presentation: 'article',
      },
      {
        key: 'ai-engineering',
        label: 'AI Engineering',
        description: 'Building with models, in practice.',
        presentation: 'article',
      },
      {
        key: 'research-labs',
        label: 'Research Labs',
        description: 'What the labs are working on.',
        presentation: 'article',
      },
      {
        key: 'papers',
        label: 'Research Papers',
        description: 'Papers with momentum behind them.',
        presentation: 'paper',
      },
    ],
  },
  {
    kind: 'SECURITY',
    slug: 'security',
    label: 'Security',
    description: 'Breaches, advisories and the research that lands before the patch.',
    limit: 40,
    preview: 6,
    sections: [
      {
        key: 'news',
        label: 'News',
        description: 'Breaches, vulnerabilities and the people covering them.',
        presentation: 'article',
      },
      {
        key: 'threat-intel',
        label: 'Threat Intelligence',
        description: 'What defenders are seeing.',
        presentation: 'article',
      },
      {
        key: 'advisories',
        label: 'Advisories',
        description: 'Official notices worth acting on.',
        presentation: 'article',
      },
    ],
  },
];

export const tabBySlug = (slug: string): TabDefinition | undefined =>
  TABS.find((tab) => tab.slug === slug);

export const tabByKind = (kind: SourceKind): TabDefinition => {
  const tab = TABS.find((entry) => entry.kind === kind);
  if (!tab) throw new Error(`Unknown content tab: ${kind}`);
  return tab;
};

export const sectionOf = (kind: SourceKind, key: string): SectionDefinition | undefined =>
  tabByKind(kind).sections.find((section) => section.key === key);

export const isEventSection = (kind: SourceKind, section: string): boolean =>
  sectionOf(kind, section)?.presentation === 'event';

export const sectionLimitFor = (kind: SourceKind): number => tabByKind(kind).limit;

/**
 * Turns whatever is stored into a complete, valid order for every tab: unknown keys are dropped,
 * duplicates removed, and missing sections appended. Shared by the settings API and the session
 * payload so both always describe the same order.
 */
export const normalizeSectionOrder = (value: unknown): Record<string, string[]> => {
  const source =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};

  const result: Record<string, string[]> = {};
  for (const tab of TABS) {
    const fallback = tab.sections.map((section) => section.key);
    const raw = source[tab.slug];
    const requested = Array.isArray(raw)
      ? [...new Set(raw)].filter(
          (key): key is string => typeof key === 'string' && fallback.includes(key),
        )
      : [];

    for (const key of fallback) {
      if (!requested.includes(key)) requested.push(key);
    }
    result[tab.slug] = requested;
  }
  return result;
};
