// ============================================================
// מגבלות אורך — לא חוסמים משתמש, מתאימים ושומרים
//
// עמודות ה-string ב-Strapi מוגבלות ל-255 תווים (עמודות text — בלי הגבלה).
// ערך ארוך יותר לא נדחה בצורה מסודרת: מסד הנתונים נכשל ו-Strapi מחזיר 500
// גנרי, והרשומה כולה לא נשמרת בגלל שדה אחד. (באינדקס: קישור וואטסאפ עם טקסט
// מודבק של 480 תווים הפיל כך הגשת עסק שלמה, והמשתמש ראה "לא קרה כלום".)
//
// לכן: חותכים לאורך המותר ושומרים, ורושמים ביומן מה נחתך. החיתוך קורה לפני
// הכתיבה, בנקודה אחת (ראו createItem ב-db.ts), כך שגם טופס חדש שנשכח
// ממנו לא יכול להפיל שמירה.
// ============================================================

/** אורך מקסימלי של עמודת string ב-Strapi */
export const STRING_MAX = 255;

/** חותך מחרוזת לאורך מותר. ערך שאינו מחרוזת מוחזר כמחרוזת ריקה. */
export function clip(value: unknown, max: number = STRING_MAX): string {
    const s = typeof value === 'string' ? value : value == null ? '' : String(value);
    return s.length > max ? s.slice(0, max) : s;
}

/**
 * מתאים את העמודות שנקראות לאורך שה-string של Strapi מקבל. משנה את `values`
 * במקום, ומחזיר את שמות העמודות שנחתכו — כדי שהקורא ירשום אותן ביומן.
 */
export function fitStrings(values: Record<string, unknown>, columns: readonly string[]): string[] {
    const changed: string[] = [];
    for (const k of columns) {
        const v = values[k];
        if (typeof v === 'string' && v.length > STRING_MAX) {
            values[k] = v.slice(0, STRING_MAX);
            changed.push(k);
        }
    }
    return changed;
}

/**
 * קישור מתוך מה שהוקלד או הודבק: מחלץ את כתובת ה-URL מטקסט מודבק (הודעה שלמה
 * עם קישור בתוכה), מוסיף https:// למי ששכח, ואם עדיין ארוך מדי — בלי פרמטרי
 * השאילתה. ריק אם אין שם קישור שאפשר לשמור.
 */
export function fitUrl(raw: unknown, max: number = STRING_MAX): string {
    const v = clip(raw, 4000).trim();
    if (!v) return '';
    let url = v.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? '';
    if (!url) {
        // בלי https:// — "my-site.co.il/page" הוא קישור, "שלום עולם" הוא לא
        const bare = v.match(/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$/i)?.[0];
        if (!bare) return '';
        url = `https://${bare}`;
    }
    if (url.length > max) url = url.split(/[?#]/)[0];
    return url.length <= max ? url : '';
}

/**
 * טלפון כפי שהוקלד: משאירים ספרות, +, מקפים, רווחים וסוגריים בלבד (מי שהדביק
 * "050-1234567 (דנה)" לא נחסם), וחותכים ל-30 תווים.
 */
export function fitPhone(raw: unknown): string {
    return clip(raw, 200)
        .replace(/[^\d+\-\s()]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 30);
}
