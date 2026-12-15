// ============================================================
// viewAsAuth.ts — מי רשאי/ת "לצפות כ…", והסשן של "גולש מחובר" (ראו viewAs.ts).
//
// ההרשאה נבדקת בכל בקשה מחדש מול Strapi, לפי הסשן האמיתי (העוגייה לבדה לא נותנת כלום):
// כל מנהל/ת של האתר — אדמין ועדי שכונות, סופר-אדמין, בעל/ת האתר (resolveRole).
//
// "גולש מחובר" = חשבון אמיתי משותף לכל הרשת ב-Strapi ("גולש לדוגמה", בלי תפקידים ובלי תוכן).
// מוצאים אותו לפי האימייל בטוקן השרת (לא לפי מזהה קבוע), ובונים את הסשן שלו באותה פונקציה
// ש-auth.ts בונה בה סשן כשחשבון מתחבר. בלי ה-JWT האישי שלו: באתר הזה כל קריאה שנשענת על
// JWT (resolveRole) נופלת לחיפוש לפי אימייל בטוקן השרת, עם אותה תוצאה.
// ============================================================

import type { Session } from '@auth/sveltekit';
import type { JWT } from '@auth/core/jwt';
import { sessionFromToken } from '../../auth';
import { getUserByEmail, type DbUser } from './db';
import { resolveRole } from './adsAdmin';
import { avatarSrc } from './userAvatar';

export const MEMBER_EMAIL = 'viewas-member@gofreeil.com';
const MEMBER_TTL_MS = 10 * 60 * 1000;
let memberCache: { at: number; user: DbUser } | null = null;

/** האם מי שמחובר/ת באמת (לא בצפייה) מנהל/ת של האתר — בדיקה טרייה מול Strapi */
export async function mayViewAs(real: Session | null): Promise<boolean> {
    if (!real?.user) return false;
    return !!(await resolveRole(real).catch(() => null));
}

/** החשבון "גולש לדוגמה" (במטמון ~10 דקות), או null אם לא נמצא / חסום */
export async function memberAccount(): Promise<DbUser | null> {
    if (memberCache && Date.now() - memberCache.at < MEMBER_TTL_MS) return memberCache.user;
    const u = await getUserByEmail(MEMBER_EMAIL).catch(() => undefined);
    if (!u || (u.email ?? '').trim().toLowerCase() !== MEMBER_EMAIL || u.banned) {
        console.warn('[view-as] member account unavailable:', u ? 'blocked or mismatched' : 'not found');
        memberCache = null;
        return null;
    }
    memberCache = { at: Date.now(), user: u };
    return u;
}

/**
 * הסשן כפי ש-auth.ts בונה אותו כשהחשבון מתחבר באימייל וסיסמה: ה-callback של jwt ממלא את
 * הטוקן (מזהה האתר, שם, אימייל, תפקיד, שכונה, חסימה, תמונה), ו-sessionFromToken בונה ממנו את הסשן.
 */
export function memberSession(u: DbUser, expires: string): Session {
    const token: JWT = {
        name: u.name,
        email: u.email,
        picture: avatarSrc(u.avatar_url) || undefined,
        sub: u.id,
        dbUserId: u.id,
        provider: 'credentials',
        role: u.role,
        neighborhood: u.neighborhood,
        banned: u.banned,
    };
    const base = { user: { name: token.name, email: token.email, image: token.picture }, expires } as Session;
    return sessionFromToken(base, token);
}
