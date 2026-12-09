// ============================================================
// writeGuard.ts — כתיבה ל-Strapi שלא נכשלת בשקט ושאפשר לשחזר מהיומן
//
// הלקח (index, 2026-12-09): שדה אחד ארוך הפיל כתיבה ב-500 גנרי, ביומן לא היה
// אפשר לדעת מה נשלח, והמשתמש ראה "לא קרה כלום". לכן כל כתיבה של משתמש:
//   • תקלת שרת (5xx) או רשת רגעית → ניסיון חוזר אחד אחרי 1.5 שניות, עם warn.
//     שגיאת 4xx היא תשובה סופית — לא מנסים שוב.
//   • כשל סופי → שורת יומן אחת עם הסיבה ו*סיכום מה נשלח*: אורכי שדות ומזהים,
//     לעולם לא התוכן עצמו (בלי טקסטים, טלפונים, אימיילים או סיסמאות).
// ============================================================

const RETRY_DELAY_MS = 1500;

/** תקלה שלא באשמת הקלט: תשובת 5xx של Strapi, או שהשרת לא ענה בכלל */
export function isTransientWriteError(e: unknown): boolean {
    const msg = e instanceof Error ? e.message : String(e ?? '');
    if (/→ 5\d\d/.test(msg)) return true;
    const name = e instanceof Error ? e.name : '';
    return name === 'TimeoutError' || name === 'AbortError' || /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT/i.test(msg);
}

/**
 * סיכום של אובייקט שנשלח, בלי תוכן: מחרוזת → אורכה, מערך → מספר הפריטים,
 * אובייקט → מפתחותיו, מספר/בוליאני → כמות. מזהים קצרים אפשר להעביר בנפרד.
 */
export function lens(obj: Record<string, unknown> | null | undefined): Record<string, number | string | boolean> {
    const out: Record<string, number | string | boolean> = {};
    for (const [k, v] of Object.entries(obj ?? {})) {
        if (v == null) out[k] = 0;
        else if (typeof v === 'string') out[k] = v.length;
        else if (Array.isArray(v)) out[k] = `[${v.length}]`;
        else if (typeof v === 'object') out[k] = `{${Object.keys(v as object).join(',')}}`;
        else if (typeof v === 'number') out[k] = Number.isFinite(v) ? 1 : 0;
        else out[k] = Boolean(v);
    }
    return out;
}

function logFailure(label: string, e: unknown, summary?: () => unknown): void {
    let sent = '';
    try {
        sent = summary ? JSON.stringify(summary()) : '';
    } catch {
        sent = '(סיכום נכשל)';
    }
    console.error(`[${label}] write failed:`, e instanceof Error ? e.message.slice(0, 400) : e, sent ? `| sent: ${sent}` : '');
}

/**
 * מריץ כתיבה. 5xx/רשת → ניסיון חוזר אחד; כשל סופי נרשם עם `summary()` וזורק הלאה
 * (הקורא מחליט איזו הודעה להציג — והטופס נשאר מלא).
 */
export async function writeWithRetry<T>(label: string, run: () => Promise<T>, summary?: () => unknown): Promise<T> {
    try {
        return await run();
    } catch (first) {
        if (!isTransientWriteError(first)) {
            logFailure(label, first, summary);
            throw first;
        }
        console.warn(`[${label}] transient write error, retrying once:`, first instanceof Error ? first.message.slice(0, 160) : first);
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        try {
            return await run();
        } catch (second) {
            logFailure(label, second, summary);
            throw second;
        }
    }
}
