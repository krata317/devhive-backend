import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { ADMIN_USERNAME, OTP_TTL_MINUTES } from '../../config/constants.js';
import { AppError } from '../../lib/errors.js';
import { hashPassword } from '../auth/password.js';
import { enforceOtpRequestLimits, issueOtp, verifyOtpCode } from '../auth/service.js';
import { sendTransactionalEmail } from '../email/service.js';
import { writeAuditLog } from './audit.js';

const adminEmail = (): string => env.ADMIN_EMAIL.trim().toLowerCase();

/**
 * The operator password can only be changed from the portal, and only through a code sent to
 * the address configured in `ADMIN_EMAIL`. The terminal can set the password once, at creation.
 */
export const requestAdminPasswordReset = async (ip?: string): Promise<void> => {
  const admin = await prisma.adminUser.findUnique({
    where: { username: ADMIN_USERNAME },
    select: { id: true },
  });
  if (!admin) return;

  const email = adminEmail();
  await enforceOtpRequestLimits(email, 'admin-reset', ip);
  const code = await issueOtp(email, 'ADMIN_PASSWORD_RESET', ip);

  await sendTransactionalEmail({
    to: env.ADMIN_EMAIL,
    template: 'admin-password-reset',
    params: { code, expiresInMinutes: OTP_TTL_MINUTES },
  });
};

export const completeAdminPasswordReset = async (input: {
  code: string;
  newPassword: string;
}): Promise<void> => {
  const admin = await prisma.adminUser.findUnique({ where: { username: ADMIN_USERNAME } });
  if (!admin) throw new AppError('BAD_REQUEST', 'That code is invalid or has expired');

  const result = await verifyOtpCode(adminEmail(), 'ADMIN_PASSWORD_RESET', input.code);
  if (!result.ok) {
    if (result.reason === 'attempts') {
      throw new AppError('RATE_LIMITED', 'Too many incorrect codes. Request a new one.');
    }
    throw new AppError('BAD_REQUEST', 'That code is invalid or has expired');
  }

  const passwordHash = await hashPassword(input.newPassword);
  await prisma.$transaction([
    prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash } }),
    prisma.adminSession.deleteMany({ where: { adminId: admin.id } }),
  ]);

  await writeAuditLog({
    actorType: 'SYSTEM',
    action: 'admin.password_reset',
    targetType: 'AdminUser',
    targetId: admin.id,
  });
};
