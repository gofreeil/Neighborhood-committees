import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { setViewAs } from '$lib/server/viewAs';

/**
 * יעד היציאה. Auth.js כבר מחק את עוגיית הסשן שלו לפני ההפניה לכאן,
 * ונשאר לנקות את הטוקן של Strapi - כל server action קוראת אותו ישירות
 * מהעוגייה, ולכן בלי המחיקה המשתמש היה ממשיך לפעול בשם עצמו אחרי היציאה.
 */
export const GET: RequestHandler = async ({ cookies }) => {
    cookies.delete('strapi_jwt', { path: '/' });
    // "התחבר כ…" נמשך עד ההתנתקות — אחרי כניסה מחדש רואים את התצוגה האמיתית
    setViewAs(cookies, null);
    throw redirect(303, '/');
};
