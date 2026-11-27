import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { prisma } from '../lib/prisma.js';
import { hashPassword } from '../modules/auth/password.js';
import { writeAuditLog } from '../modules/admin/audit.js';
import { ADMIN_USERNAME } from '../config/constants.js';

const { values } = parseArgs({
  options: {
    password: { type: 'string' },
  },
  allowPositionals: false,
});

const main = async (): Promise<void> => {
  const providedPassword = values.password ?? process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '';

  const existing = await prisma.adminUser.findFirst({ select: { username: true } });
  if (existing) {
    process.stderr.write(
      `The admin account "${existing.username}" already exists.\n` +
        'Change its password from the admin portal: /admin/login → "Reset it by email".\n',
    );
    process.exitCode = 1;
    return;
  }

  const generated = providedPassword.length === 0;
  const password = generated ? randomBytes(18).toString('base64url') : providedPassword;

  if (password.length < 12) {
    process.stderr.write('The admin password must be at least 12 characters.\n');
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);
  const admin = await prisma.adminUser.create({
    data: { username: ADMIN_USERNAME, passwordHash },
    select: { id: true, username: true },
  });

  await writeAuditLog({
    actorType: 'SYSTEM',
    action: 'admin.bootstrap',
    targetType: 'AdminUser',
    targetId: admin.id,
    metadata: { username: admin.username },
  });

  process.stdout.write(`Admin created: ${admin.username}\n`);
  if (generated) {
    process.stdout.write(
      `Generated password (store it now, it will not be shown again): ${password}\n`,
    );
  }
  process.stdout.write(
    'Password changes: /admin/login → "Reset it by email" (code goes to ADMIN_EMAIL)\n',
  );
};

main()
  .catch((error: unknown) => {
    process.stderr.write(`Admin bootstrap failed: ${String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
