import { withGuestView } from '$lib/server/viewAs';
import { handle as authHandle } from './auth';
import { shareSessionHandle } from '$lib/server/sharedSession';
import { ssoAutoAdopt } from '$lib/server/ssoAdopt';
import { sequence } from '@sveltejs/kit/hooks';
import type { Handle } from '@sveltejs/kit';
import { VIEW_AS_COOKIE } from '$lib/server/viewAs';

/**
 * אחרי auth - אם המשתמש מחובר ויש לו strapiJwt בסשן אך אין cookie,
 * נשמור את ה-JWT ב-HttpOnly cookie (ל-7 ימים).
 * מאפשר לכל שרת-אקשן לקרוא את הטוקן מה-cookie ולשלוח ל-Strapi.
 */
/** בדיקת חסימה - אם המשתמש banned מפנים לדף חסימה */
const checkBanned: Handle = async ({ event, resolve }) => {
    // לא חוסם את דף החסימה עצמו, login, יציאה, ו-API של auth
    const path = event.url.pathname;
    if (path === '/banned' || path.startsWith('/api/auth') || path === '/login' || path === '/logout') {
        return resolve(event);
    }
    try {
        const session = await event.locals.auth();
        if (session?.user?.banned) {
            return new Response(null, {
                status: 302,
                headers: { location: '/banned' },
            });
        }
    } catch { /* ignore */ }
    return resolve(event);
};

const setStrApiCookie: Handle = async ({ event, resolve }) => {
    if (!event.cookies.get('strapi_jwt')) {
        try {
            const session = await event.locals.auth();
            const jwt = (session?.user as { strapiJwt?: string } | undefined)?.strapiJwt;
            if (jwt) {
                event.cookies.set('strapi_jwt', jwt, {
                    httpOnly: true,
                    secure:   process.env.NODE_ENV === 'production',
                    sameSite: 'strict',
                    path:     '/',
                    maxAge:   60 * 60 * 24 * 365,
                });
            }
        } catch { /* ignore - session unavailable */ }
    }
    return resolve(event);
};

/**
 * נתיב תמונות הפרסומות - ציבורי לחלוטין ולא תלוי-משתמש, ולכן עוקף את
 * שרשרת ה-auth: @auth/sveltekit מוסיף Set-Cookie לכל תשובה, ו-Vercel לעולם
 * לא שומר בקאש הקצה תשובה שנושאת עוגייה. בלי העקיפה ה-CDN היה מחזיר MISS
 * בכל בקשת תמונה, והבייטים היו יוצאים מה-origin מחדש בכל פעם.
 */
const PUBLIC_IMAGE_PATH = /^\/api\/ad-image\/[^/]+\/[^/]+$/;

// נתיבי סריקה של בוטים (וורדפרס/PHP/קבצי סודות) — לאתר הזה אין אף אחד מהם. בלי הקיצור כל
// ניסיון כזה מרנדר את דף ה-404 המלא (כולל ה-layout) ועולה זמן CPU; עונים בשורה אחת, ו-s-maxage
// נותן ל-CDN של Vercel לזכור את התשובה כך שחזרה על אותו נתיב לא מגיעה לפונקציה.
const JUNK_PATH =
    /\.(?:php\d*|aspx?|jsp|cgi)$|^\/(?:wp-[^/]*|wordpress|phpmyadmin|cgi-bin|\.env[^/]*|\.git|\.aws|\.ssh)(?:\/|$)/i;

// עוגיית הסשן של Auth.js (גם בגרסה המאובטחת __Secure-, וגם כשהיא מפוצלת ל-.0/.1)
const SESSION_COOKIE = /(?:^|;\s*)[^=;\s]*session-token[^=;]*=/;

/**
 * מבקר בלי עוגיית סשן הוא אנונימי בהכרח, ו-Auth.js היה מחזיר לו null בכל מקרה — אבל רק אחרי
 * שבנה את כל ההגדרות מחדש (וזה קורה בכל בקשה, גם של בוטים). בלי עוגייה — null מיד.
 * רץ אחרי authHandle, כך שנתיבי /auth/* (התחברות) ממשיכים להיות מטופלים כרגיל.
 */
const skipAuthWhenAnonymous: Handle = async ({ event, resolve }) => {
    if (!SESSION_COOKIE.test(event.request.headers.get('cookie') ?? '')) {
        event.locals.auth = async () => null;
    }
    return resolve(event);
};

/**
 * עוטפים את ה-handle של Auth ב-try/catch.
 * אם ה-JWT קיים בעוגייה אבל לא תקין (למשל AUTH_SECRET שונה),
 * @auth/sveltekit עלול לזרוק - ואז כל הדפים מקבלים 500.
 * הפתרון: אם handle זורק, נמשיך ב-resolve רגיל (משתמש אנונימי).
 */
/**
 * "כניסה כמשתמש רגיל" (viewAs.ts): מנהל/ת עם העוגייה מקבל/ת סשן בתפקיד user,
 * כך שכל בדיקות session.user.role רואות משתמש רגיל.
 */
const viewAsHandle: Handle = async ({ event, resolve }) => {
    const mode = event.cookies.get(VIEW_AS_COOKIE);
    if (mode === '1' || mode === 'admin') {
        const auth = event.locals.auth;
        event.locals.auth = async () => {
            const session = await auth();
            if (!session?.user) return session;
            const real = session.user.role as string | undefined;
            const role = mode === '1' ? 'user' : real === 'super_admin' ? 'nc_admin' : real;
            return { ...session, user: { ...session.user, role: role as typeof session.user.role } };
        };
    }
    return resolve(event);
};

const appHandle: Handle = async ({ event, resolve }) => {
    if (event.request.method === 'GET' && JUNK_PATH.test(event.url.pathname)) {
        return new Response('Not found', {
            status: 404,
            headers: {
                'content-type': 'text/plain; charset=utf-8',
                'cache-control': 'public, s-maxage=86400',
            },
        });
    }
    if (PUBLIC_IMAGE_PATH.test(event.url.pathname)) {
        event.locals.auth = async () => null;
        return await resolve(event);
    }
    try {
        return await sequence(ssoAutoAdopt, authHandle, skipAuthWhenAnonymous, viewAsHandle, shareSessionHandle, checkBanned, setStrApiCookie)({ event, resolve });
    } catch (err) {
        console.warn('[hooks] auth handle threw - continuing anonymously:', err);
        // fallback: מגדיר auth בטוח כדי שקוד downstream לא יזרוק TypeError
        if (!event.locals.auth) {
            event.locals.auth = async () => null;
        }
        return await resolve(event);
    }
};

export const handle: Handle = withGuestView(appHandle);
