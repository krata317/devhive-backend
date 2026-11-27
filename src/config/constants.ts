export const API_PREFIX = '/api/v1';

export const SESSION_COOKIE = 'devhive_session';
export const CSRF_COOKIE = 'devhive_csrf';
export const CSRF_HEADER = 'x-csrf-token';
export const ADMIN_SESSION_COOKIE = 'devhive_admin_session';

export const SESSION_TTL_DAYS = 90;
export const ADMIN_SESSION_TTL_HOURS = 12;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_LIMIT = 10;
export const OTP_RESEND_WINDOW_MINUTES = 30;
export const LOGIN_FAIL_LIMIT = 5;
export const LOGIN_FAIL_WINDOW_MINUTES = 30;
export const LOGIN_COOLDOWN_MINUTES = 60;
export const PASSWORD_RESET_TTL_MINUTES = 30;
export const REGISTRATION_TOKEN_TTL_MINUTES = 30;
export const APPEAL_WINDOW_DAYS = 7;
export const ACCOUNT_DELETION_GRACE_DAYS = 7;
export const WARNING_WINDOW_DAYS = 150;
export const NOTIFICATION_TTL_DAYS = 14;
export const POST_RATE_LIMIT = 5;
export const POST_RATE_WINDOW_MINUTES = 60;
export const MAX_REPLIES_PER_ROOT = 10;
export const NEWS_ITEMS_PER_SECTION = 50;
export const EVENT_ITEMS_PER_SECTION = 25;
export const TRENDING_ITEMS_PER_SECTION = 25;
export const PODCAST_ITEMS_PER_SECTION = 25;
/** Only the newest N entries are kept from each podcast feed, before the section cap applies. */
export const PODCAST_ITEMS_PER_FETCH = 20;
/**
 * How many external sources are fetched at once. A refresh run must finish well inside the
 * 30-minute news schedule, and one unresponsive publisher must not delay the rest.
 */
export const REFRESH_CONCURRENCY = 4;
export const MODERATION_CASE_RETENTION_DAYS = 30;
/**
 * After an automated check finds nothing wrong, the same revision of the same post is not
 * re-checked for this long. Reports in that window are accepted and ignored, which stops a
 * single account (or a group) from driving repeated provider calls on one post.
 */
export const REPORT_RECHECK_COOLDOWN_HOURS = 6;
/** Reports one account may submit per day, across all posts. */
export const REPORT_DAILY_LIMIT = 25;
/** Author-deleted posts with no replies or reposts are purged after this window. */
export const REMOVED_POST_RETENTION_DAYS = 30;

export const BAN_SCHEDULE_DAYS: Record<number, number | 'permanent'> = {
  1: 0,
  2: 1,
  3: 3,
  4: 7,
  5: 14,
  6: 30,
  7: 60,
  8: 'permanent',
};

export const DELETED_AUTHOR_LABEL = 'Developer 404';
export const DELETED_PROFILE_PATH = '/users/deleted';

/** The single operator account. The username is fixed; only the password is configurable. */
export const ADMIN_USERNAME = 'DevHiveAdmin';

export const NEWS_SECTIONS = ['trending', 'leaders', 'ai', 'security', 'india'] as const;
export const EVENT_SECTIONS = ['contests', 'hackathons', 'ctf'] as const;
export const TRENDING_SECTIONS = [
  'youtube',
  'repositories',
  'models',
  'datasets',
  'papers',
] as const;
export const PODCAST_SECTIONS = [
  'changelog',
  'freecodecamp',
  'sedaily',
  'infoq',
  'syntax',
] as const;
