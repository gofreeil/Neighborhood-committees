import { redirect, fail } from '@sveltejs/kit';
import { strapiLogin, getStrapiMe, bestStrapiName, friendlyName, strapiErrorInfo, resendConfirmation } from '$lib/server/strapiClient';
import { resolveReturn } from '$lib/server/authReturn';
import { oauthEnabled } from '../../auth';
import type { PageServerLoad, Actions } from './$types';
import { SHARED_COOKIE, sharedCookieOptions } from '$lib/server/recovery';

// מספר הוואטסאפ של אדמין הרשת (כפתור "נתקלת בבעיה?"): מקור אחד באתר הקהילה, עם גיבוי קבוע
let supportWaCache: { at: number; wa: string } | null = null;
async function fetchSupportWa(): Promise<string> {
	if (supportWaCache && Date.now() - supportWaCache.at < 5 * 60_000) return supportWaCache.wa;
	let wa = '972508750632';
	try {
		const r = await fetch('https://community.gofreeil.com/api/support-wa', { signal: AbortSignal.timeout(1500) });
		const j = (await r.json()) as { wa?: string };
		if (j?.wa && /^\d{11,13}$/.test(j.wa)) wa = j.wa;
	} catch { /* נשאר הגיבוי */ }
	supportWaCache = { at: Date.now(), wa };
	return wa;
}

export const load: PageServerLoad = async (event) => {
    const session = await event.locals.auth();

    if (session?.user) {
        const redirectTo = event.url.searchParams.get('redirect') ?? '/';
        throw redirect(302, redirectTo);
    }

    // זיהוי מראש דרך העוגייה המשותפת gofreeil-auth (.gofreeil.com): מי שכבר מחובר
    // באתר אחר של יוצאים לחירות רואה "המשך כ-<שם>" בלחיצה אחת. עוגייה מתה או
    // חסרה → null, וכפתור ה-SSO מוצג כאפשרות משנית בלבד (לא כהבטחה שתיכשל).
    let ssoName: string | null = null;
    const sharedJwt = event.cookies.get('gofreeil-auth');
    if (sharedJwt) {
        try {
            const me = await getStrapiMe(sharedJwt);
            if (me?.email) ssoName = friendlyName(bestStrapiName(me), me.email) || 'חבר הקהילה';
        } catch { /* Strapi לא זמין - מציגים את הדף הרגיל */ }
    }

    return { supportWa: await fetchSupportWa(),
        ssoName,
        // כפתור Google/Facebook מוצג רק אם הספק באמת מוגדר (מפתחות ב-env)
        oauth: oauthEnabled,
        // היעד, או הבקשה הממתינה מהעוגייה (נכנסו מכפתור ההתחברות הכללי אחרי אישור מייל)
        redirectTo:  resolveReturn(event.url, event.cookies),
        error:       event.url.searchParams.get('error') ?? null,
        registered:  event.url.searchParams.get('registered') === '1',
        // מילוי מראש: מי שהגיע מ"האימייל כבר רשום" בהרשמה לא מקליד אותו שוב
        email:       (event.url.searchParams.get('email') ?? '').trim().slice(0, 254),
    };
};

/**
 * למה כניסה נכשלה, בעברית: הסיסמה שגויה היא לא אותו דבר כמו "השרת לא ענה"
 * או "האימייל לא אושר" — לכל אחד מהם יש פעולה אחרת. `code` מאפשר לדף להציע אותה.
 */
function loginFailure(err: unknown): { status: number; error: string; code: string } {
    const { status, message, network } = strapiErrorInfo(err);
    const text = message.toLowerCase();
    if (network) {
        return { status: 503, code: 'server', error: 'שרת ההתחברות לא ענה (תקלה זמנית), ולכן הסיסמה לא נבדקה. נסו שוב בעוד רגע.' };
    }
    if (status === 429 || text.includes('too many')) {
        return { status: 429, code: 'rate', error: 'יותר מדי ניסיונות כניסה. המתינו כמה דקות ונסו שוב.' };
    }
    if (text.includes('not confirmed')) {
        return { status: 403, code: 'unconfirmed', error: 'האימייל הזה עוד לא אושר. פתחו את מייל האישור שקיבלתם בהרשמה ולחצו על הקישור שבו.' };
    }
    if (text.includes('blocked')) {
        return { status: 403, code: 'blocked', error: 'החשבון הזה נחסם. כתבו לאדמין בוואטסאפ (הקישור "נתקלת בבעיה?" שמעל הכפתור) ונבדוק.' };
    }
    return { status: 401, code: 'bad', error: 'אימייל או סיסמה שגויים.' };
}

export const actions: Actions = {
    /**
     * שלב 1: בדיקת אימייל+סיסמה בשרת (validation + Strapi JWT cookie).
     * אם הכל תקין, מחזיר { success: true } -
     * ואז הקליינט קורא ל-signIn('credentials') של Auth.js.
     */
    credentials: async (event) => {
        const { cookies } = event;
        const formData   = await event.request.formData();
        const email      = (formData.get('email')    as string)?.trim().toLowerCase();
        const password   = formData.get('password')  as string;

        if (!email || !password) {
            return fail(400, { error: 'יש למלא אימייל וסיסמה' });
        }

        // התחברות ישירה דרך Strapi
        try {
            const { jwt } = await strapiLogin(email, password);
            cookies.set('strapi_jwt', jwt, {
                httpOnly: true,
                secure:   process.env.NODE_ENV === 'production',
                sameSite: 'strict',
                path:     '/',
                maxAge:   60 * 60 * 24 * 365,
            });
            // מזוהה מיד בכל אתרי הרשת (*.gofreeil.com)
            cookies.set(SHARED_COOKIE, jwt, sharedCookieOptions(event.url));
        } catch (e) {
            const f = loginFailure(e);
            // בלי האימייל והסיסמה ביומן — רק סוג הכשל והסטטוס
            console.warn('[login] strapiLogin failed:', f.code, strapiErrorInfo(e).status ?? 'no-response');
            return fail(f.status, { error: f.error, code: f.code });
        }

        return { success: true };
    },

    /** מייל האישור לא הגיע / אבד: שולחים שוב (Strapi מגביל קצב בעצמו) */
    resend: async (event) => {
        const email = String((await event.request.formData()).get('email') ?? '').trim().toLowerCase().slice(0, 254);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return fail(400, { error: 'כתבו את כתובת האימייל שאיתה נרשמתם, ואז לחצו שוב.', code: 'email' });
        }
        try {
            await resendConfirmation(email);
        } catch (e) {
            const { status } = strapiErrorInfo(e);
            console.warn('[login] resendConfirmation failed:', status ?? 'no-response');
            return fail(status === 429 ? 429 : 503, {
                error: status === 429
                    ? 'ביקשתם מייל אישור לא מזמן. המתינו כמה דקות ובדקו גם בתיקיית הספאם.'
                    : 'לא הצלחנו לשלוח מייל אישור כרגע (תקלה זמנית). נסו שוב בעוד רגע.',
                code: 'resend-failed'
            });
        }
        return { resent: true, resentTo: email };
    },
};
