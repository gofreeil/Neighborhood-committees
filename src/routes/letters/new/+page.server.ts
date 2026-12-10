import { redirect, error, fail } from '@sveltejs/kit';
import { getUserById } from '$lib/server/db';
import { canManageLetters, createLetter, parseLetterForm } from '$lib/server/letters';
import { lens, writeWithRetry } from '$lib/server/writeGuard';
import type { PageServerLoad, Actions } from './$types';

const EMPTY = { title: '', subject: '', body: '', to: '', cc: '', source: '', deadline: '' };

// פתיחת מכתב חדש - רכזי שכונות ואדמינים בלבד
export const load: PageServerLoad = async (event) => {
    const session = await event.locals.auth();
    if (!session?.user) throw redirect(302, '/login?redirect=/letters/new');
    if (!(await canManageLetters(session))) {
        throw error(403, 'פתיחת מכתב משותף שמורה לרכזי השכונות. רוצים לפתוח מכתב? פנו לרכז/ת השכונה שלכם.');
    }
    return { values: EMPTY };
};

export const actions: Actions = {
    default: async (event) => {
        const parsed = parseLetterForm(await event.request.formData());

        // גם כשהחיבור פג או שאין הרשאה, מה שנכתב חוזר לטופס. עם EMPTY הטופס התרוקן,
        // והשמירה האוטומטית של הטיוטה הייתה דורסת את המכתב בטופס הריק.
        const session = await event.locals.auth();
        if (!session?.user) {
            return fail(401, {
                error: 'החיבור לחשבון פג, ולכן המכתב לא נפתח. התחברו מחדש וחזרו לכאן: מה שכתבתם שמור בדפדפן ויחזור לטופס.',
                values: parsed.values,
            });
        }
        if (!(await canManageLetters(session))) {
            return fail(403, {
                error: 'פתיחת מכתב משותף שמורה לרכזי השכונות, ולכן המכתב לא נפתח. מה שכתבתם נשאר בטופס: העבירו אותו לרכז/ת השכונה שלכם.',
                values: parsed.values,
            });
        }

        if ('error' in parsed) return fail(400, { error: parsed.error, values: parsed.values });

        // שם הרכז ושכונתו - מהפרופיל המשותף, ובנפילה-אחורה מהסשן
        let name = session.user.name ?? '';
        let neighborhood = session.user.neighborhood ?? '';
        try {
            const profile = await getUserById(session.user.id);
            if (profile) {
                name = profile.name || name;
                neighborhood = profile.neighborhood || neighborhood;
            }
        } catch { /* use session defaults */ }

        let id = '';
        try {
            // תקלת 5xx רגעית של Strapi מקבלת ניסיון חוזר אחד; כשל סופי נרשם ביומן
            // עם אורכי השדות שנשלחו (בלי התוכן), כדי שאפשר יהיה לדעת מה נפל.
            const letter = await writeWithRetry(
                'letters/new',
                () => createLetter(parsed.input, name || 'רכז/ת שכונה', neighborhood, session.user.id),
                () => ({ fields: lens({ ...parsed.values }), to: parsed.input.to.length, cc: parsed.input.cc.length, author: name.length }),
            );
            id = letter.id;
        } catch {
            return fail(500, {
                error: 'המכתב לא נפתח - תקלה זמנית בשרת. מה שכתבתם נשאר בטופס, נסו שוב בעוד רגע.',
                values: parsed.values,
            });
        }

        throw redirect(303, `/letters/${id}`);
    },
};
