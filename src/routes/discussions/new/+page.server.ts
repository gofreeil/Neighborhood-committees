import { redirect, fail } from '@sveltejs/kit';
import { createDiscussion, getUserById } from '$lib/server/db';
import { writeWithRetry } from '$lib/server/writeGuard';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async (event) => {
    const session = await event.locals.auth();
    if (!session?.user) {
        throw redirect(302, '/login?redirect=/discussions/new');
    }

    let name = session.user.name ?? '';
    let neighborhood = (session.user as { neighborhood?: string }).neighborhood ?? '';
    try {
        const profile = await getUserById(session.user.id as string);
        if (profile) {
            name = profile.name || name;
            neighborhood = profile.neighborhood || neighborhood;
        }
    } catch { /* use session defaults */ }

    const author = neighborhood ? `${name} · ${neighborhood}` : name;
    return { author };
};

export const actions: Actions = {
    default: async (event) => {
        const fd = await event.request.formData();
        // כותרת/שם ארוכים מדי לא מפילים את הדיון: חותכים לאורך שהטופס מאפשר (160 / 80 ומעלה עד עמודת ה-255)
        const title  = (fd.get('title')  as string ?? '').trim().slice(0, 160);
        const authorRaw = (fd.get('author') as string ?? '').trim();
        const author = authorRaw.slice(0, 200) || 'תושב/ה';

        const session = await event.locals.auth();
        if (!session?.user) {
            // מה שנכתב חוזר לטופס גם כשהחיבור פג; בלי זה השדות היו מתרוקנים
            return fail(401, {
                error: 'החיבור לחשבון פג, ולכן הדיון לא נפתח. התחברו מחדש וחזרו לכאן: מה שכתבתם שמור בדפדפן ויחזור לטופס.',
                title,
                author: authorRaw,
            });
        }

        if (title.length < 8) {
            return fail(400, { error: 'כותרת הדיון קצרה מדי (לפחות 8 תווים).', title, author: authorRaw });
        }

        try {
            await writeWithRetry(
                'discussions/new',
                () => createDiscussion(title, author, session.user.id as string),
                () => ({ title: title.length, author: author.length }),
            );
        } catch {
            return fail(500, {
                error: 'הדיון לא נפתח - תקלה זמנית בשרת. מה שכתבתם נשאר בטופס, נסו שוב בעוד רגע.',
                title,
                author: authorRaw,
            });
        }

        throw redirect(303, '/discussions');
    },
};
