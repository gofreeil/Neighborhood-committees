// ============================================================
// viewAsPeople.ts — את מי אפשר לבחור ב"התחבר כ…" (הפס הצף ViewAsUser.svelte → /api/view-as).
// שלוש רשימות: מנהלי האתר, רכזי שכונות, וחיפוש משתמש/ת (שם, אימייל או טלפון; בלי חיפוש —
// מי שפעל/ה לאחרונה באתר). הרשאת הצפייה עצמה נבדקת ב-viewAsAuth.ts בכל בקשה.
// ============================================================

import { DISCUSSION_CATEGORY, ENGAGEMENT_CATEGORY, MARKETPLACE_CATEGORY, findUsers, type DbUser } from './db';
import { friendlyName, strapiGet } from './strapiClient';
import { LETTER_CATEGORY } from './letters';

export interface ViewAsPerson {
    id: string;
    name: string;
    /** שורת זיהוי קטנה: תפקיד / שכונה / עיר / אימייל */
    sub: string;
}

const ROLE_LABEL: Record<string, string> = {
    super_admin: 'סופר אדמין',
    nc_admin: 'אדמין ועדי שכונות',
    neighborhood_admin: 'רכז/ת שכונה',
};

const nameOf = (u: DbUser) => friendlyName(u.nickname || u.name, u.email) || 'משתמש/ת';
const subOf = (u: DbUser) =>
    [ROLE_LABEL[u.role] ?? '', u.coordinator_of.length ? `רכז/ת: ${u.coordinator_of.join(', ')}` : u.neighborhood, u.city]
        .filter(Boolean)
        .join(' · ') || u.email || '';
/** השורה ברשימה (הרשימות מחזירות DbUser, כדי שהבדיקה מי מותר תיעשה בלי שליפה נוספת) */
export const toPerson = (u: DbUser): ViewAsPerson => ({ id: u.id, name: nameOf(u), sub: subOf(u) });
const byName = (a: DbUser, b: DbUser) => nameOf(a).localeCompare(nameOf(b), 'he');

/** מנהלי האתר (סופר-אדמין, אדמין ועדי שכונות) */
export async function listAdmins(): Promise<DbUser[]> {
    const users = await findUsers({
        'filters[app_role][$in][0]': 'super_admin',
        'filters[app_role][$in][1]': 'nc_admin',
        'pagination[limit]': '200',
    });
    return users.filter((u) => !u.banned).sort(byName);
}

/** רכזי השכונות — תפקיד neighborhood_admin, או שכונות ב-coordinator_of (כמו canManageLetters) */
export async function listCoordinators(): Promise<DbUser[]> {
    const [byRole, byList] = await Promise.all([
        findUsers({ 'filters[app_role][$eq]': 'neighborhood_admin', 'pagination[limit]': '500' }),
        findUsers({ 'filters[coordinator_of][$notNull]': 'true', 'pagination[limit]': '500' }).catch(() => [] as DbUser[]),
    ]);
    const seen = new Set<string>();
    return [...byRole, ...byList]
        .filter((u) => !u.banned && (u.role === 'neighborhood_admin' || u.coordinator_of.length > 0))
        .filter((u) => !seen.has(u.id) && !!seen.add(u.id))
        .sort(byName);
}

/**
 * בלי חיפוש: מי שפעל/ה לאחרונה באתר (הצבעה, הצטרפות, דיון, מכתב, נקודת איסוף), ואם הם מעטים —
 * גם התושבים האחרונים שבחרו שכונה (כך רואים את האתר כמו תושב/ת רגיל/ה).
 */
async function recentlyActive(limit: number): Promise<DbUser[]> {
    const [active, residents] = await Promise.all([
        withContent(limit),
        findUsers({
            'filters[neighborhood][$notNull]': 'true',
            'filters[neighborhood][$ne]': '',
            sort: 'createdAt:desc',
            'pagination[limit]': String(limit),
        }).catch(() => [] as DbUser[]),
    ]);
    const seen = new Set<string>();
    return [...active, ...residents.filter((u) => !u.banned)]
        .filter((u) => !seen.has(u.id) && !!seen.add(u.id))
        .slice(0, limit);
}

/** מי שיש לו/ה תוכן באתר, מהאחרון */
async function withContent(limit: number): Promise<DbUser[]> {
    const params: Record<string, string> = {
        sort: 'createdAt:desc',
        'pagination[pageSize]': '200',
        'fields[0]': 'user_id',
    };
    [ENGAGEMENT_CATEGORY, DISCUSSION_CATEGORY, LETTER_CATEGORY, MARKETPLACE_CATEGORY].forEach((c, i) => {
        params[`filters[category][$in][${i}]`] = c;
    });
    const res = await strapiGet<{ data?: { user_id?: string | null }[] }>('/api/items', params);
    const ids: string[] = [];
    for (const it of res.data ?? []) {
        const id = String(it.user_id ?? '').trim();
        if (id && !ids.includes(id)) ids.push(id);
        if (ids.length >= limit) break;
    }
    if (!ids.length) return [];
    const q: Record<string, string> = { 'pagination[limit]': String(ids.length * 2) };
    ids.forEach((id, i) => (q[`filters[$or][${i}][external_id][$eq]`] = id));
    const numeric = ids.filter((id) => /^\d+$/.test(id));
    numeric.forEach((id, i) => (q[`filters[$or][${ids.length + i}][id][$eq]`] = id));
    const users = await findUsers(q);
    const byId = new Map(users.map((u) => [u.id, u]));
    return ids.map((id) => byId.get(id)).filter((u): u is DbUser => !!u && !u.banned);
}

/** חיפוש משתמש/ת לפי שם, אימייל או טלפון (2 תווים לפחות). בלי חיפוש — מי שפעל/ה לאחרונה באתר */
export async function searchPeople(q: string, limit = 20): Promise<DbUser[]> {
    const term = q.trim();
    if (term.length < 2) return recentlyActive(limit);
    const params: Record<string, string> = {
        'filters[$or][0][email][$containsi]': term,
        'filters[$or][1][username][$containsi]': term,
        'filters[$or][2][nickname][$containsi]': term,
        'filters[$or][3][phone][$containsi]': term,
        'pagination[limit]': String(limit),
        sort: 'id:desc',
    };
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 4 && digits !== term) params['filters[$or][4][phone][$containsi]'] = digits;
    return findUsers(params);
}
