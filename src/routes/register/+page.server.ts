import { redirect, fail } from '@sveltejs/kit';
import { strapiRegister, strapiErrorInfo } from '$lib/server/strapiClient';
import { registerWithCredentials, updateUserProfile } from '$lib/server/db';
import { resolveReturn } from '$lib/server/authReturn';
import type { PageServerLoad, Actions } from './$types';
import { SHARED_COOKIE, sharedCookieOptions } from '$lib/server/recovery';
import { writeWithRetry, lens } from '$lib/server/writeGuard';
import { clip } from '$lib/fieldLimits';

export const load: PageServerLoad = async (event) => {
    const session = await event.locals.auth();

    // כבר מחובר - אין מה להירשם
    if (session?.user) {
        throw redirect(302, '/');
    }

    return {
        // היעד נשמר גם בעוגייה: אחרי אישור המייל והתחברות בלי יעד חוזרים אליו
        redirectTo: resolveReturn(event.url, event.cookies),
    };
};

/**
 * תרגום שגיאות Strapi להודעות בעברית: מה קרה, ומה לעשות עכשיו.
 * `code` מאפשר לדף להציע פעולה (למשל כפתור "להתחברות" כשהאימייל כבר רשום).
 */
function registerFailure(err: unknown): { status: number; error: string; code: string } {
    const { status, message, network } = strapiErrorInfo(err);
    const text = message.toLowerCase();
    // תקלת שרת / רשת: לא באשמת הקלט, והחשבון אולי כבר נוצר לפני שהתשובה נקטעה
    if (network) {
        return {
            status: 503,
            code: 'server',
            error: 'שרת ההרשמה לא ענה (תקלה זמנית). מה שמילאתם נשמר — נסו שוב בעוד רגע. אם כבר נרשמתם קודם, היכנסו מדף ההתחברות.',
        };
    }
    if (text.includes('taken') || text.includes('already')) {
        return { status: 400, code: 'taken', error: 'האימייל הזה כבר רשום אצלנו.' };
    }
    if (text.includes('password')) {
        return { status: 400, code: 'password', error: 'הסיסמה אינה עומדת בדרישות. בחרו סיסמה של 6 תווים לפחות.' };
    }
    if (text.includes('email')) {
        return { status: 400, code: 'email', error: 'כתובת האימייל אינה תקינה. בדקו שהקלדתם אותה נכון.' };
    }
    return { status: status && status >= 400 ? status : 400, code: 'other', error: 'ההרשמה נכשלה. נסו שוב בעוד רגע.' };
}

export const actions: Actions = {
    /**
     * שלב 1: יצירת המשתמש ב-Strapi (users-permissions) וקישורו לרשומת הקהילה.
     * אם Strapi מחזיר JWT - שומרים בעוגייה והקליינט ממשיך ל-signIn('credentials'),
     * בדיוק כמו במסך ההתחברות. אם אישור אימייל מופעל ב-Strapi אין JWT,
     * ואז מבקשים מהמשתמש לאשר את המייל לפני ההתחברות.
     */
    register: async (event) => {
        const { cookies } = event;
        const formData = await event.request.formData();
        // השם נחתך (שדה ה-nickname ב-Strapi הוא string של 255) — שם ארוך לא מפיל הרשמה
        const name = clip((formData.get('name') as string)?.trim(), 80);
        const email = clip((formData.get('email') as string)?.trim().toLowerCase(), 254);
        const password = formData.get('password') as string;
        const passwordConfirm = formData.get('passwordConfirm') as string;

        if (!name || !email || !password) {
            return fail(400, { error: 'יש למלא שם, אימייל וסיסמה', code: 'missing' });
        }
        if (name.length < 2) {
            return fail(400, { error: 'שם מלא — קצר מדי. כתבו לפחות 2 אותיות.', code: 'name' });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return fail(400, { error: 'כתובת האימייל אינה תקינה. בדקו שהקלדתם אותה נכון.', code: 'email' });
        }
        if (password.length < 6) {
            return fail(400, { error: 'הסיסמה חייבת להכיל לפחות 6 תווים', code: 'password' });
        }
        if (password !== passwordConfirm) {
            return fail(400, { error: 'הסיסמאות אינן תואמות. הקלידו את אותה סיסמה בשני השדות.', code: 'mismatch' });
        }

        // username חייב להיות ייחודי ב-Strapi; האימייל ייחודי ממילא, לכן הוא המזהה
        // הבטוח ביותר. השם האמיתי נשמר ב-nickname, ומשם הוא מוצג באתר.
        let jwt: string | undefined;
        try {
            // תקלת שרת רגעית: ניסיון נוסף אחד. כשל סופי נרשם עם אורכי השדות (לא התוכן).
            const res = await writeWithRetry('register', () => strapiRegister(email, email, password), () => ({
                lens: lens({ name, email, password }),
            }));
            jwt = res.jwt;
        } catch (e) {
            const f = registerFailure(e);
            return fail(f.status, { error: f.error, code: f.code });
        }

        // קישור רשומת ה-Strapi ל-external_id (credentials_<email>) ושמירת השם להצגה
        try {
            await registerWithCredentials(name, email, password, jwt);
            await updateUserProfile(`credentials_${email}`, { name }, jwt);
        } catch (e) {
            // החשבון עצמו נוצר - לא מפילים את ההרשמה בגלל סנכרון הפרופיל
            console.warn('[register] community-user sync failed:', e);
        }

        // אישור אימייל מופעל ב-Strapi - אין JWT, אי אפשר להתחבר עדיין
        if (!jwt) {
            return { success: true, needsConfirmation: true };
        }

        cookies.set('strapi_jwt', jwt, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            path: '/',
            maxAge: 60 * 60 * 24 * 365,
        });
        // מזוהה מיד בכל אתרי הרשת (*.gofreeil.com)
        cookies.set(SHARED_COOKIE, jwt, sharedCookieOptions(event.url));

        return { success: true, needsConfirmation: false };
    },
};
