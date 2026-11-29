import { env } from '../../config/env.js';

export type EmailTemplate =
  | 'otp-register'
  | 'otp-password-reset'
  | 'otp-email-change'
  | 'otp-account-deletion'
  | 'admin-password-reset'
  | 'welcome'
  | 'password-changed'
  | 'report-acknowledgement'
  | 'moderation-hidden'
  | 'moderation-removed'
  | 'appeal-decision'
  | 'account-deletion-scheduled'
  | 'account-deletion-cancelled'
  | 'account-deleted'
  | 'warning-issued'
  | 'ban-applied';

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export interface EmailParams {
  displayName?: string;
  username?: string;
  code?: string;
  expiresInMinutes?: number;
  postTitle?: string;
  appealUrl?: string;
  appealDeadline?: string;
  reason?: string;
  warningCount?: number;
  banDays?: number;
  permanent?: boolean;
  deletionDate?: string;
  decision?: 'accepted' | 'rejected';
  actionUrl?: string;
}

/* --------------------------------------------------------------------------
   Brand
   Matches the DevHive web palette with inline styles for reliable rendering
   across email clients.
-------------------------------------------------------------------------- */

const INK = '#181610';
const MUTED = '#5C574B';
const SUBTLE = '#918A7A';
const LINE = '#E3DED3';
const CANVAS = '#F6F4EF';
const SURFACE = '#FFFEFB';
const ACCENT = '#B8431F';

const SANS = "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',Cambria,serif";
const MONO = "'JetBrains Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const baseUrl = (): string => env.SITE_URL.replace(/\/$/, '');

const layout = (options: {
  title: string;
  preheader: string;
  body: string;
  footerNote?: string;
}): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>${escapeHtml(options.title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${CANVAS};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(
      options.preheader,
    )}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CANVAS};padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${SURFACE};border:1px solid ${LINE};border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:22px 32px;border-bottom:1px solid ${LINE};">
                <span style="font-family:${SERIF};font-size:21px;font-weight:400;letter-spacing:-0.02em;color:${INK};">DevHive</span>
                <span style="display:inline-block;width:5px;height:5px;border-radius:999px;background:${ACCENT};margin-left:7px;vertical-align:middle;"></span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                ${options.body}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;border-top:1px solid ${LINE};background:${CANVAS};">
                <p style="margin:0;font-family:${SANS};font-size:12px;line-height:1.6;color:${SUBTLE};">
                  ${options.footerNote ? `${escapeHtml(options.footerNote)}<br />` : ''}
                  <a href="${baseUrl()}/terms" style="color:${MUTED};text-decoration:underline;">Terms</a>
                  &nbsp;·&nbsp;
                  <a href="${baseUrl()}/privacy" style="color:${MUTED};text-decoration:underline;">Privacy</a>
                  &nbsp;·&nbsp; DevHive
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

const eyebrow = (label: string): string =>
  `<p style="margin:0 0 8px;font-family:${MONO};font-size:11px;font-weight:600;letter-spacing:0.1em;text-transform:uppercase;color:${ACCENT};">${escapeHtml(
    label,
  )}</p>`;

const heading = (text: string): string =>
  `<h1 style="margin:0 0 16px;font-family:${SERIF};font-size:27px;line-height:1.15;letter-spacing:-0.02em;color:${INK};font-weight:400;">${escapeHtml(
    text,
  )}</h1>`;

const paragraph = (text: string): string =>
  `<p style="margin:0 0 14px;font-family:${SANS};font-size:15px;line-height:1.65;color:${MUTED};">${text}</p>`;

const button = (url: string, label: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;">
    <tr>
      <td style="background:${ACCENT};border-radius:10px;">
        <a href="${escapeHtml(
          url,
        )}" style="display:inline-block;padding:12px 22px;font-family:${SANS};font-size:14px;font-weight:600;color:#FFF8F3;text-decoration:none;">${escapeHtml(
          label,
        )}</a>
      </td>
    </tr>
  </table>`;

const codeBlock = (code: string): string =>
  `<div style="margin:22px 0;padding:18px;border:1px solid ${LINE};border-radius:12px;background:${CANVAS};text-align:center;">
    <span style="font-family:${MONO};font-size:30px;letter-spacing:0.3em;font-weight:700;color:${INK};">${escapeHtml(
      code,
    )}</span>
  </div>`;

const note = (text: string): string =>
  `<p style="margin:18px 0 0;font-family:${SANS};font-size:13px;line-height:1.6;color:${SUBTLE};">${text}</p>`;

const details = (rows: Array<{ label: string; value: string }>): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;border:1px solid ${LINE};border-radius:12px;overflow:hidden;">
    ${rows
      .map(
        (row) =>
          `<tr>
            <td style="padding:11px 16px;border-bottom:1px solid ${LINE};font-family:${MONO};font-size:10.5px;letter-spacing:0.08em;text-transform:uppercase;color:${SUBTLE};">${escapeHtml(
              row.label,
            )}</td>
            <td style="padding:11px 16px;border-bottom:1px solid ${LINE};font-family:${SANS};font-size:13.5px;font-weight:500;color:${INK};text-align:right;">${escapeHtml(
              row.value,
            )}</td>
          </tr>`,
      )
      .join('')}
  </table>`;

const greeting = (params: EmailParams): string =>
  params.displayName ? `Hi ${escapeHtml(params.displayName)},` : 'Hi there,';

const plain = (parts: string[]): string => parts.filter(Boolean).join('\n\n');

export const renderEmail = (template: EmailTemplate, params: EmailParams): EmailContent => {
  const root = baseUrl();
  const expires = params.expiresInMinutes ?? 10;

  switch (template) {
    case 'otp-register':
      return {
        subject: 'Verify your DevHive email',
        html: layout({
          title: 'Verify your DevHive email',
          preheader: `Your verification code is ${params.code ?? ''}.`,
          body:
            eyebrow('Email verification') +
            heading('Verify your email address') +
            paragraph(greeting(params)) +
            paragraph(
              `Use this one-time code to finish creating your DevHive account. It expires in ${expires} minutes.`,
            ) +
            codeBlock(params.code ?? '') +
            note(
              "Didn't request this? You can safely ignore this email — no account will be created.",
            ),
        }),
        text: plain([
          'Verify your email address',
          `Your verification code: ${params.code}`,
          `This code expires in ${expires} minutes.`,
          "Didn't request this? You can safely ignore this email.",
        ]),
      };

    case 'otp-password-reset':
      return {
        subject: 'Reset your DevHive password',
        html: layout({
          title: 'Reset your DevHive password',
          preheader: `Your password reset code is ${params.code ?? ''}.`,
          body:
            eyebrow('Security') +
            heading('Reset your password') +
            paragraph(greeting(params)) +
            paragraph(
              `Enter this code to set a new password for your DevHive account. It expires in ${expires} minutes.`,
            ) +
            codeBlock(params.code ?? '') +
            note("If you didn't ask to reset your password, you can safely ignore this email."),
        }),
        text: plain([
          'Reset your DevHive password',
          `Your reset code: ${params.code}`,
          `This code expires in ${expires} minutes.`,
          "If you didn't request this, you can safely ignore this email.",
        ]),
      };

    case 'otp-email-change':
      return {
        subject: 'Confirm your new DevHive email',
        html: layout({
          title: 'Confirm your new DevHive email',
          preheader: `Your confirmation code is ${params.code ?? ''}.`,
          body:
            eyebrow('Email update') +
            heading('Confirm your new email address') +
            paragraph(greeting(params)) +
            paragraph(
              `Enter this code to switch your DevHive account to this email address. It expires in ${expires} minutes.`,
            ) +
            codeBlock(params.code ?? '') +
            note(
              "Your current email stays active until you verify this code. Didn't request this? You can ignore this message.",
            ),
        }),
        text: plain([
          'Confirm your new email address',
          `Your confirmation code: ${params.code}`,
          `This code expires in ${expires} minutes.`,
          'Your current email stays active until you confirm.',
        ]),
      };

    case 'admin-password-reset':
      return {
        subject: 'DevHive operator password reset',
        html: layout({
          title: 'Reset operator password',
          preheader: 'Your DevHive operator password reset code.',
          body:
            eyebrow('Admin console') +
            heading('Reset operator password') +
            paragraph(
              `Enter this one-time code in the admin portal to set a new operator password. It expires in ${expires} minutes.`,
            ) +
            codeBlock(params.code ?? '') +
            note(
              "If you didn't request this reset, secure this mailbox immediately and review the audit log.",
            ),
        }),
        text: plain([
          'Reset operator password',
          `Your code: ${params.code}`,
          `This code expires in ${expires} minutes.`,
          "If you didn't request this, secure this mailbox and review the audit log.",
        ]),
      };

    case 'otp-account-deletion':
      return {
        subject: 'Confirm account deletion',
        html: layout({
          title: 'Confirm account deletion',
          preheader: 'Your DevHive account deletion code.',
          body:
            eyebrow('Account deletion') +
            heading('Confirm account deletion') +
            paragraph(greeting(params)) +
            paragraph(
              'Enter this code to schedule your DevHive account for deletion. You will be signed out immediately, and permanent deletion will happen after a 7-day grace period.',
            ) +
            codeBlock(params.code ?? '') +
            note(
              "If you didn't request this, change your password right away. Nothing has been scheduled yet.",
            ),
        }),
        text: plain([
          'Confirm account deletion',
          `Your code: ${params.code}`,
          'Confirming signs you out and schedules permanent deletion in 7 days.',
          "If you didn't request this, change your password immediately.",
        ]),
      };

    case 'welcome':
      return {
        subject: 'Welcome to DevHive',
        html: layout({
          title: 'Welcome to DevHive',
          preheader: 'Your DevHive account is ready.',
          body:
            eyebrow('Welcome') +
            heading('Welcome to DevHive') +
            paragraph(greeting(params)) +
            paragraph(
              `Your account <strong style="color:${INK};">@${escapeHtml(
                params.username ?? '',
              )}</strong> is ready. Start a thread, follow a few people, or just read for a while — there's no rush here.`,
            ) +
            button(root, 'Open DevHive') +
            note('Your profile, appearance and privacy settings live in Settings.'),
        }),
        text: plain([
          'Welcome to DevHive',
          `Your account @${params.username ?? ''} is ready.`,
          `Open DevHive: ${root}`,
        ]),
      };

    case 'password-changed':
      return {
        subject: 'Your DevHive password was changed',
        html: layout({
          title: 'Password changed',
          preheader: 'All active sessions have been signed out.',
          body:
            eyebrow('Security') +
            heading('Your password was changed') +
            paragraph(greeting(params)) +
            paragraph(
              'Your DevHive password was recently updated, and all active sessions have been signed out across your devices.',
            ) +
            button(`${root}/forgot-password`, 'Reset password') +
            note(
              "If this was you, you're all set. If you didn't make this change, reset your password right away.",
            ),
        }),
        text: plain([
          'Your DevHive password was changed',
          'All active sessions were signed out.',
          `If this wasn't you, reset your password here: ${root}/forgot-password`,
        ]),
      };

    case 'report-acknowledgement':
      return {
        subject: 'Thanks for your report',
        html: layout({
          title: 'Report received',
          preheader: 'We have received your report.',
          body:
            eyebrow('Moderation') +
            heading('We received your report') +
            paragraph(greeting(params)) +
            paragraph(
              `Thank you for flagging "${escapeHtml(
                params.postTitle ?? 'a post',
              )}". We review every report against our community guidelines.`,
            ) +
            note('For privacy, we do not share the outcome of individual reports.'),
        }),
        text: plain([
          'We received your report',
          `Reported post: ${params.postTitle ?? 'a post'}`,
          'Thank you for helping keep DevHive constructive.',
        ]),
      };

    case 'moderation-hidden':
      return {
        subject: 'Your post is hidden pending review',
        html: layout({
          title: 'Post hidden pending review',
          preheader: 'You have 7 days to submit an appeal.',
          body:
            eyebrow('Moderation') +
            heading('Your post is hidden pending review') +
            paragraph(greeting(params)) +
            paragraph(
              `"${escapeHtml(
                params.postTitle ?? 'Your post',
              )}" was flagged by our automated review and is temporarily hidden from the community.`,
            ) +
            details([
              { label: 'Appeal deadline', value: params.appealDeadline ?? '7 days' },
              { label: 'If not appealed', value: 'Post removed, warning issued' },
            ]) +
            (params.appealUrl ? button(params.appealUrl, 'Submit an appeal') : '') +
            note('Every appeal is reviewed by a human moderator.'),
        }),
        text: plain([
          'Your post is hidden pending review',
          `Post: ${params.postTitle ?? 'Your post'}`,
          `Appeal by ${params.appealDeadline ?? 'the deadline'}: ${params.appealUrl ?? ''}`,
          'If unappealed, the post will be removed and a warning issued.',
        ]),
      };

    case 'moderation-removed':
      return {
        subject: 'Your post was removed',
        html: layout({
          title: 'Post removed',
          preheader: 'A warning was added to your account.',
          body:
            eyebrow('Moderation') +
            heading('Your post was removed') +
            paragraph(greeting(params)) +
            paragraph(
              `"${escapeHtml(
                params.postTitle ?? 'Your post',
              )}" was removed for violating our community guidelines, and a warning has been added to your account.`,
            ) +
            note('Repeated warnings can result in temporary or permanent posting restrictions.'),
        }),
        text: plain([
          'Your post was removed',
          `Post: ${params.postTitle ?? 'Your post'}`,
          'A warning has been added to your account.',
        ]),
      };

    case 'appeal-decision': {
      const accepted = params.decision === 'accepted';
      return {
        subject: accepted ? 'Your appeal was approved' : 'Your appeal was declined',
        html: layout({
          title: accepted ? 'Appeal approved' : 'Appeal declined',
          preheader: accepted
            ? 'Your post is live again.'
            : 'The post has been removed and a warning added.',
          body:
            eyebrow('Moderation') +
            heading(accepted ? 'Your appeal was approved' : 'Your appeal was declined') +
            paragraph(greeting(params)) +
            paragraph(
              accepted
                ? `Good news — your appeal for "${escapeHtml(
                    params.postTitle ?? 'your post',
                  )}" was approved. Your post is visible again and no warning was added.`
                : `After review, your appeal for "${escapeHtml(
                    params.postTitle ?? 'your post',
                  )}" was declined. The post has been removed and a warning has been added to your account.`,
            ) +
            note('This decision is final.'),
        }),
        text: plain([
          accepted ? 'Your appeal was approved' : 'Your appeal was declined',
          `Post: ${params.postTitle ?? 'your post'}`,
          accepted
            ? 'Your post is visible again and no warning was added.'
            : 'The post was removed and a warning was added.',
        ]),
      };
    }

    case 'account-deletion-scheduled':
      return {
        subject: 'Your DevHive account is scheduled for deletion',
        html: layout({
          title: 'Account deletion scheduled',
          preheader: 'You have 7 days to cancel this request.',
          body:
            eyebrow('Account') +
            heading('Account deletion scheduled') +
            paragraph(greeting(params)) +
            paragraph(
              'Your DevHive account has been scheduled for permanent deletion, and you have been signed out.',
            ) +
            details([
              { label: 'Deletion date', value: params.deletionDate ?? 'Scheduled date' },
              { label: 'Grace period', value: '7 days' },
            ]) +
            button(`${root}/settings/account`, 'Cancel deletion') +
            note(
              'You can sign back in anytime before the deletion date to cancel. Afterward, your personal data is erased and your posts remain anonymized under "Developer 404".',
            ),
        }),
        text: plain([
          'Your DevHive account is scheduled for deletion',
          `Deletion date: ${params.deletionDate ?? 'Scheduled date'}`,
          `Cancel before then: ${root}/settings/account`,
          'After deletion, your posts remain anonymized under "Developer 404".',
        ]),
      };

    case 'account-deletion-cancelled':
      return {
        subject: 'Account deletion cancelled',
        html: layout({
          title: 'Account deletion cancelled',
          preheader: 'Your DevHive account is active again.',
          body:
            eyebrow('Account') +
            heading('Account deletion cancelled') +
            paragraph(greeting(params)) +
            paragraph(
              'Your deletion request has been cancelled and your DevHive account is active again. Nothing was removed.',
            ) +
            button(`${root}/buzz`, 'Back to Buzz') +
            note(
              "If you didn't cancel this request, change your password immediately and review your active sessions.",
            ),
        }),
        text: plain([
          'Account deletion cancelled',
          'Your account is active again.',
          `Open Buzz: ${root}/buzz`,
          "If this wasn't you, change your password immediately.",
        ]),
      };

    case 'account-deleted':
      return {
        subject: 'Your DevHive account has been deleted',
        html: layout({
          title: 'Account deleted',
          preheader: 'Your personal information has been removed.',
          body:
            eyebrow('Account') +
            heading('Your account has been deleted') +
            paragraph(
              'Your DevHive account and personal data have been permanently removed. Any public posts or replies remain visible under "Developer 404" and are no longer connected to you.',
            ) +
            note('You are welcome to create a new account with this email anytime.'),
        }),
        text: plain([
          'Your DevHive account has been deleted',
          'Your personal data has been permanently removed.',
          'Public posts remain anonymized under "Developer 404".',
        ]),
      };

    case 'warning-issued':
      return {
        subject: 'Warning added to your DevHive account',
        html: layout({
          title: 'Account warning',
          preheader: 'Please review the community guidelines.',
          body:
            eyebrow('Account') +
            heading('A warning was added to your account') +
            paragraph(greeting(params)) +
            paragraph(
              `Your account received a warning for "${escapeHtml(
                params.reason ?? 'a community guideline violation',
              )}". You currently have ${params.warningCount ?? 1} active warning(s).`,
            ) +
            details([
              { label: 'Active warnings', value: String(params.warningCount ?? 1) },
              { label: 'Expires after', value: '150 days' },
            ]) +
            note(
              'Accumulating two active warnings triggers a 1-day posting restriction, with longer restrictions for further warnings.',
            ),
        }),
        text: plain([
          'A warning was added to your account',
          `Reason: ${params.reason ?? 'community guideline violation'}`,
          `Active warnings: ${params.warningCount ?? 1}`,
          'Warnings expire after 150 days.',
        ]),
      };

    case 'ban-applied':
      return {
        subject: params.permanent
          ? 'Your DevHive account is permanently suspended'
          : 'Your DevHive account is temporarily restricted',
        html: layout({
          title: params.permanent ? 'Account permanently suspended' : 'Account restricted',
          preheader: params.permanent
            ? 'You can still read Buzz.'
            : `A ${params.banDays ?? 1}-day restriction is active.`,
          body:
            eyebrow('Account') +
            heading(
              params.permanent
                ? 'Your account is permanently suspended'
                : 'Your account is temporarily restricted',
            ) +
            paragraph(greeting(params)) +
            paragraph(
              params.permanent
                ? 'Your account has been permanently suspended from posting, replying, and voting. You can still read Buzz and delete your own posts.'
                : `Your account is restricted for ${
                    params.banDays ?? 1
                  } day(s). You can still read Buzz and delete your own posts, and full access will resume when the restriction ends.`,
            ) +
            note('Further violations may lead to longer or permanent restrictions.'),
        }),
        text: params.permanent
          ? 'Your DevHive account has been permanently suspended.'
          : `Your DevHive account is restricted for ${params.banDays ?? 1} day(s).`,
      };

    default:
      return {
        subject: 'DevHive notification',
        html: layout({
          title: 'DevHive',
          preheader: 'You have a new notification.',
          body: heading('DevHive') + paragraph('You have a new notification on DevHive.'),
        }),
        text: 'You have a new notification on DevHive.',
      };
  }
};
