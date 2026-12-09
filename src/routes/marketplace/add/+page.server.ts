import { redirect, fail } from '@sveltejs/kit';
import { createItem, getUserById, MARKETPLACE_CATEGORY } from '$lib/server/db';
import { fitPhone } from '$lib/fieldLimits';
import { lens, writeWithRetry } from '$lib/server/writeGuard';
import type { PageServerLoad, Actions } from './$types';

const CATEGORY_EMOJI: Record<string, string> = {
    'רהיטים': '🛋️',
    'מוצרי חשמל': '📺',
    'ילדים וצעצועים': '🧸',
    'כלי בית': '🍽️',
    'ספרים': '📚',
    'ספורט': '🚲',
    'גינה': '🌱',
    'שונות': '📦',
};

export const load: PageServerLoad = async (event) => {
    const session = await event.locals.auth();
    if (!session?.user) {
        throw redirect(302, '/login?redirect=/marketplace/add');
    }

    // ברירות מחדל מהפרופיל
    let neighborhood = (session.user as { neighborhood?: string }).neighborhood ?? '';
    let city = '';
    let name = session.user.name ?? '';
    try {
        const profile = await getUserById(session.user.id as string);
        if (profile) {
            neighborhood = profile.neighborhood || neighborhood;
            city = profile.city || '';
            name = profile.name || name;
        }
    } catch { /* ignore - use session defaults */ }

    return { neighborhood, city, name };
};

export const actions: Actions = {
    default: async (event) => {
        const session = await event.locals.auth();
        if (!session?.user) {
            return fail(401, { error: 'יש להתחבר כדי לפרסם מוצר.', values: { title: '', priceRaw: '', description: '', phone: '' } });
        }

        const fd = await event.request.formData();
        // טקסט ארוך מדי לא מפיל את הפרסום: חותכים לאורכים שהטופס מאפשר (maxlength) ושומרים,
        // והטלפון מנוקה לספרות וסימני חיוג (הדבקה של "050-123 וואטסאפ" לא נכשלת)
        const clip = (k: string, max: number) => (fd.get(k) as string ?? '').trim().slice(0, max);
        const title    = clip('title', 120);
        const priceRaw = clip('price', 20);
        const productCategory = clip('product_category', 60) || 'שונות';
        const description = clip('description', 1000);
        const phone    = fitPhone((fd.get('phone') as string ?? ''));
        const sellerName = clip('seller_name', 60);
        const neighborhood = clip('neighborhood', 60);
        const city     = clip('city', 60);

        const price = Number(priceRaw.replace(/[^\d.]/g, ''));

        if (!title) return fail(400, { error: 'יש למלא שם מוצר.', values: { title, priceRaw, description, phone } });
        if (!priceRaw || Number.isNaN(price) || price < 0) {
            return fail(400, { error: 'יש למלא מחיר תקין (מספר, למשל 450).', values: { title, priceRaw, description, phone } });
        }
        if (!/\d/.test(phone)) return fail(400, { error: 'יש למלא טלפון ליצירת קשר (ספרות, למשל 050-1234567).', values: { title, priceRaw, description, phone } });

        const input = {
            category:     MARKETPLACE_CATEGORY,
            label:        title,
            description,
            contact:      sellerName,
            phone,
            neighborhood,
            city,
            icon:         CATEGORY_EMOJI[productCategory] ?? '🛍️',
            color:        'emerald',
            user_id:      session.user.id as string,
            extra_fields: {
                price,
                product_category: productCategory,
                seller_name: sellerName,
            },
        };

        try {
            // 5xx רגעי של Strapi: ניסיון חוזר אחד; כשל סופי נרשם עם אורכי השדות (בלי התוכן)
            await writeWithRetry(
                'marketplace/add',
                () => createItem(input),
                () => lens({ title, description, phone, sellerName, neighborhood, city, productCategory, price }),
            );
        } catch {
            return fail(500, {
                error: 'המוצר לא פורסם - תקלה זמנית בשרת. מה שמילאתם נשאר בטופס, נסו שוב בעוד רגע.',
                values: { title, priceRaw, description, phone },
            });
        }

        throw redirect(303, '/marketplace');
    },
};
