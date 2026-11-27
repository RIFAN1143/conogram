import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { hashPassword } from './auth.ts';

export const OFFICIAL_ADMIN_UID = 'conogram_official';
export const OFFICIAL_ADMIN_AVATAR = '/assets/aistudio/svgviewer-png-output_e34fb4ee.png';

export function getOfficialAdminEmail(): string {
  return (process.env.CONOGRAM_ADMIN_EMAIL || 'adminconogram@gmail.com')
    .trim()
    .toLowerCase();
}

export async function ensureConogramAdminSeeded(): Promise<void> {
  const adminEmail = getOfficialAdminEmail();
  const initialPassword = process.env.CONOGRAM_ADMIN_PASSWORD || '12345678';

  try {
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.email, adminEmail))
      .limit(1);

    if (!existing) {
      const passwordHash = await hashPassword(initialPassword);
      await db.insert(users).values({
        uid: OFFICIAL_ADMIN_UID,
        email: adminEmail,
        fullName: 'Conogram',
        passwordHash,
        emailVerified: true,
        isAdmin: true,
        isVerified: true,
        avatarUrl: OFFICIAL_ADMIN_AVATAR,
        about: 'Official Conogram account',
      });
      console.log(`Seeded official Conogram account (${adminEmail})`);
      return;
    }

    const updates: Partial<typeof users.$inferInsert> = {};
    if (!existing.isAdmin) updates.isAdmin = true;
    if (!existing.isVerified) updates.isVerified = true;
    if (!existing.emailVerified) updates.emailVerified = true;
    if (!existing.passwordHash) {
      updates.passwordHash = await hashPassword(initialPassword);
    }

    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date();
      await db.update(users).set(updates).where(eq(users.id, existing.id));
    }
  } catch (err) {
    console.error('Failed to ensure official Conogram admin account:', err);
  }
}
