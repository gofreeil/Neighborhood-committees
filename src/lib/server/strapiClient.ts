// ============================================================
// Strapi 5 HTTP Client
// כל הבקשות לבאקאנד עוברות דרך כאן
// ============================================================

import { isViewingAsMember } from './viewAs';

const STRAPI_URL   = process.env.STRAPI_URL   ?? 'http://localhost:1337';
// STRAPI_TOKEN - Strapi API Token עם הרשאות Full Access.
// משמש כ-fallback כשאין user JWT (למשל: מיזוג חשבונות OAuth+credentials).
// ניצור אותו ב: Strapi Admin → Settings → API Tokens → Create new token
const STRAPI_TOKEN = process.env.STRAPI_TOKEN ?? '';

const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 800;
// כניסה/הרשמה/מייל אישור: שרת שלא עונה לא אמור להשאיר את הכפתור מסתובב עד שהפלטפורמה חותכת
const AUTH_TIMEOUT_MS = 10_000;

/** שגיאה ייחודית ל-content type לא רשום (404/400 מ-Strapi) */
export class StrapiContentTypeError extends Error {
    constructor(path: string, status: number) {
        super(`[Strapi] Content type not registered: ${path} (${status})`);
        this.name = 'StrapiContentTypeError';
    }
}

function getHeaders(jwt?: string): HeadersInit {
    // עדיפות: user JWT → STRAPI_TOKEN (admin fallback) → ללא auth
    const token = jwt || STRAPI_TOKEN || undefined;
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
}

function isRetryable(status: number): boolean {
    return status === 503 || status === 502 || status === 504 || status === 429;
}

function isContentTypeError(status: number, text: string): boolean {
    return status === 404 && (
        text.includes('Route not found') ||
        text.includes('Not Found') ||
        text.includes('url not found')
    );
}

async function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** "צפה כגולש מחובר" (viewAs.ts) — לקריאה בלבד: שום כתיבה לא יוצאת בזמן הצפייה */
export class ViewAsReadOnlyError extends Error {
    constructor(method: string, path: string) {
        super(`[view-as] read-only: ${method} ${path} not sent`);
        this.name = 'ViewAsReadOnlyError';
    }
}

/** רשת ביטחון מתחת ל-hook (שחוסם בקשות שינוי): כתיבה למאגר בזמן צפייה כגולש מחובר לא נשלחת */
function assertWritable(method: string, path: string): void {
    if (isViewingAsMember()) {
        console.info(`[view-as] read-only: skipped ${method} ${path}`);
        throw new ViewAsReadOnlyError(method, path);
    }
}

export async function strapiGet<T = unknown>(
    path: string,
    params?: Record<string, string>,
    jwt?: string
): Promise<T> {
    const url = new URL(STRAPI_URL + path);
    if (params) {
        Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    }

    let lastError: Error | undefined;
    for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
        try {
            const res = await fetch(url.toString(), { headers: getHeaders(jwt) });
            if (res.ok) return res.json() as Promise<T>;

            const text = await res.text();

            // content type לא רשום - אין טעם לנסות שוב
            if (isContentTypeError(res.status, text)) {
                throw new StrapiContentTypeError(path, res.status);
            }
            // שגיאת HTTP שאינה זמנית - אין טעם לנסות שוב
            if (!isRetryable(res.status)) {
                throw new Error(`[Strapi] GET ${path} → ${res.status}: ${text}`);
            }
            // שגיאה זמנית (5xx/429) - נמשיך לנסות
            lastError = new Error(`[Strapi] GET ${path} → ${res.status}: ${text}`);
        } catch (e) {
            // StrapiContentTypeError + שגיאות HTTP קבועות - זורקים מיד בלי retry
            if (e instanceof StrapiContentTypeError) throw e;
            const err = e instanceof Error ? e : new Error(String(e));
            const isHttp = err.message.startsWith('[Strapi] GET') && !err.message.includes('fetch failed');
            if (isHttp) throw err;
            // שגיאת רשת (fetch failed) - נסה שוב
            lastError = err;
        }

        if (attempt < RETRY_ATTEMPTS) {
            console.warn(`[Strapi] GET ${path} - retry ${attempt}/${RETRY_ATTEMPTS - 1}`);
            await delay(RETRY_DELAY_MS * attempt);
        }
    }
    throw lastError!;
}

export async function strapiPost<T = unknown>(path: string, body: unknown, jwt?: string): Promise<T> {
    assertWritable('POST', path);
    const res = await fetch(STRAPI_URL + path, {
        method:  'POST',
        headers: getHeaders(jwt),
        body:    JSON.stringify(body),
    });
    if (!res.ok) {
        const text = await res.text();
        if (isContentTypeError(res.status, text)) throw new StrapiContentTypeError(path, res.status);
        throw new Error(`[Strapi] POST ${path} → ${res.status}: ${text}`);
    }
    return res.json() as Promise<T>;
}

export async function strapiDelete(path: string, jwt?: string): Promise<void> {
    assertWritable('DELETE', path);
    const res = await fetch(STRAPI_URL + path, {
        method:  'DELETE',
        headers: getHeaders(jwt),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] DELETE ${path} → ${res.status}: ${text}`);
    }
}

export async function strapiPut<T = unknown>(path: string, body: unknown, jwt?: string): Promise<T> {
    assertWritable('PUT', path);
    const res = await fetch(STRAPI_URL + path, {
        method:  'PUT',
        headers: getHeaders(jwt),
        body:    JSON.stringify(body),
    });
    if (!res.ok) {
        const text = await res.text();
        if (isContentTypeError(res.status, text)) throw new StrapiContentTypeError(path, res.status);
        throw new Error(`[Strapi] PUT ${path} → ${res.status}: ${text}`);
    }
    return res.json() as Promise<T>;
}

// ============================================================
// ---- Auth (users-permissions plugin - ללא token) ----
// ============================================================

export interface StrapiUser {
    id: number;
    username: string;
    email: string;
    // שדות שם אפשריים — רק אם ה-Strapi המשותף שומר שם אמיתי (לא מובטחים)
    name?: string;
    displayName?: string;
    firstname?: string;
    lastname?: string;
    /** תמונת הפרופיל: קישור (Google/Facebook) או data:image שהועלה ידנית בקהילה */
    avatar_url?: string | null;
    /** תפקיד פר-אתר על הרשומה המשותפת (super_admin / nc_admin / ...) */
    app_role?: string | null;
}

export interface StrapiAuthResponse {
    jwt: string;
    user: StrapiUser;
}

/**
 * האם המחרוזת היא מזהה־מכונה של ספק OAuth (google_1164…, facebook_123…) ולא שם אמיתי.
 * ה-Strapi המשותף יוצר למשתמשי OAuth username בצורת "<provider>_<id>" — אסור להציג אותו.
 */
export function isMachineUsername(name: string): boolean {
    return /^[a-z][a-z0-9]*[_-]\d{5,}$/i.test(name.trim());
}

/** בוחר את השם האמיתי הטוב ביותר שקיים על רשומת ה-Strapi (username כברירת מחדל) */
export function bestStrapiName(u: Partial<StrapiUser>): string {
    const full = [u.firstname, u.lastname].filter(Boolean).join(' ').trim();
    return (u.name || u.displayName || full || u.username || '').trim();
}

/**
 * שם תצוגה ידידותי: שם אמיתי אם קיים; אחרת נגזר מהאימייל (החלק שלפני ה-@).
 * לעולם לא מחזיר מזהה־מכונה כמו google_1164… .
 */
export function friendlyName(rawName: string | null | undefined, email: string | null | undefined): string {
    const name = (rawName ?? '').trim();
    if (name && !name.includes('@') && !isMachineUsername(name)) return name;
    const local = (email ?? '').split('@')[0] ?? '';
    if (!local) return '';
    return local
        .split(/[._-]+/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
}

/** שליחת מייל לאיפוס סיסמה */
export async function forgotPassword(email: string): Promise<void> {
    const res = await fetch(STRAPI_URL + '/api/auth/forgot-password', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ email }),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] FORGOT_PASSWORD → ${res.status}: ${text}`);
    }
}

/** איפוס סיסמה עם קוד מהמייל */
export async function resetPassword(code: string, password: string, passwordConfirmation: string): Promise<void> {
    const res = await fetch(STRAPI_URL + '/api/auth/reset-password', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ code, password, passwordConfirmation }),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] RESET_PASSWORD → ${res.status}: ${text}`);
    }
}

/** שליחת מייל אישור מחדש */
export async function resendConfirmation(email: string): Promise<void> {
    const res = await fetch(STRAPI_URL + '/api/auth/send-email-confirmation', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ email }),
        signal:  AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] RESEND_CONFIRMATION → ${res.status}: ${text}`);
    }
}

/** לוגין עם אימייל + סיסמה */
export async function strapiLogin(identifier: string, password: string): Promise<StrapiAuthResponse> {
    const res = await fetch(STRAPI_URL + '/api/auth/local', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ identifier, password }),
        signal:  AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] LOGIN → ${res.status}: ${text}`);
    }
    return res.json() as Promise<StrapiAuthResponse>;
}

/**
 * אימות JWT מול ה-Strapi המשותף והחזרת המשתמש (GET /api/users/me).
 * משמש את כניסת ה-SSO ("יוצאים לחירות"): העוגייה המשותפת gofreeil-auth מכילה
 * JWT שנשתל ע"י אתר אחר תחת gofreeil.com — מאמתים אותו וקובעים מי המשתמש.
 * מחזיר null אם ה-JWT חסר/פג/לא תקין.
 */
export async function getStrapiMe(jwt: string): Promise<StrapiUser | null> {
    if (!jwt) return null;
    try {
        const res = await fetch(STRAPI_URL + '/api/users/me', {
            headers: { Authorization: `Bearer ${jwt}` },
        });
        if (!res.ok) return null;
        return (await res.json()) as StrapiUser;
    } catch {
        return null;
    }
}

// ============================================================
// ---- Users-Permissions User API ----
// ============================================================

/**
 * GET /api/users (users-permissions) - returns array directly (no {data} wrapper)
 * Uses STRAPI_TOKEN for admin access by default
 */
/**
 * /api/users מכבד רק start/limit שטוחים ומתעלם מ-pagination[...] — ואז מחזיר את *כל*
 * המשתמשים (הסריקה העמוקה בחיפוש המינוי הורידה את כל הרשימה 5 פעמים בכל חיפוש).
 * מתרגמים כאן פעם אחת, כך שכל קורא מקבל את העימוד שביקש. start/limit מפורשים גוברים.
 */
export function upUsersQuery(params: Record<string, string>): Record<string, string> {
    const pick = (k: string) => params[`pagination[${k}]`];
    const out = Object.fromEntries(Object.entries(params).filter(([k]) => !k.startsWith('pagination[')));
    const pageSize = pick('pageSize');
    const limit = out.limit ?? pick('limit') ?? pageSize;
    const page = Number(pick('page'));
    const start = out.start ?? pick('start')
        ?? (pageSize && Number.isFinite(page) && page > 1 ? String((page - 1) * Number(pageSize)) : undefined);
    if (limit !== undefined) out.limit = limit;
    if (start !== undefined) out.start = start;
    return out;
}

export async function findStrapiUpUsers(params: Record<string, string>, jwt?: string): Promise<unknown[]> {
    const url = new URL(STRAPI_URL + '/api/users');
    Object.entries(upUsersQuery(params)).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url.toString(), { headers: getHeaders(jwt) });
    if (!res.ok) {
        if (res.status === 401 || res.status === 403) return [];
        const text = await res.text();
        throw new Error(`[Strapi] GET /api/users → ${res.status}: ${text}`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : (data.data ?? []);
}

/**
 * PUT /api/users/:id (users-permissions)
 * Uses STRAPI_TOKEN by default; pass user jwt to use user's own permissions
 */
export async function updateStrapiUpUser(id: number, data: Record<string, unknown>, jwt?: string): Promise<unknown> {
    assertWritable('PUT', `/api/users/${id}`);
    const res = await fetch(STRAPI_URL + `/api/users/${id}`, {
        method:  'PUT',
        headers: getHeaders(jwt),
        body:    JSON.stringify(data),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] PUT /api/users/${id} → ${res.status}: ${text}`);
    }
    return res.json();
}

/** הרשמה עם שם משתמש, אימייל + סיסמה */
export async function strapiRegister(username: string, email: string, password: string): Promise<StrapiAuthResponse> {
    const res = await fetch(STRAPI_URL + '/api/auth/local/register', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ username, email, password }),
        signal:  AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });
    if (!res.ok) {
        const text = await res.text();
        throw new Error(`[Strapi] REGISTER → ${res.status}: ${text}`);
    }
    return res.json() as Promise<StrapiAuthResponse>;
}

/**
 * פירוק שגיאת Strapi לסטטוס ולהודעת השרת — כדי שהטופס יסביר למשתמש מה קרה
 * (אימייל תפוס, סיסמה שגויה, שרת שלא ענה) במקום "נסו שוב" אחד לכל הסיבות.
 * `network` = השרת לא ענה בכלל (או ענה 5xx): תקלה שלא באשמת הקלט.
 */
export function strapiErrorInfo(err: unknown): { status: number | null; message: string; network: boolean } {
    const raw = err instanceof Error ? err.message : String(err ?? '');
    const m = raw.match(/→ (\d{3})(?::\s*([\s\S]*))?$/);
    if (!m) {
        const name = err instanceof Error ? err.name : '';
        const network = name === 'TimeoutError' || name === 'AbortError' || /fetch failed|ECONN|ETIMEDOUT|timeout/i.test(raw);
        return { status: null, message: raw, network };
    }
    const status = Number(m[1]);
    let message = (m[2] ?? '').trim();
    try {
        message = String(JSON.parse(message)?.error?.message ?? message);
    } catch {
        // גוף שאינו JSON - נשאר כטקסט
    }
    return { status, message, network: status >= 500 };
}

/**
 * הסיבה שפעולה מול Strapi נכשלה, בעברית קצרה - להודעת השגיאה שהמנהל רואה,
 * במקום "נסו שוב" שלא אומר כלום. מפענח את הודעות השגיאה של הקובץ הזה.
 */
export function failReason(err: unknown): string {
    if (err instanceof StrapiContentTypeError) return 'האוסף לא קיים בשרת';
    if (!(err instanceof Error)) return String(err);
    if (err.name === 'TimeoutError' || err.name === 'AbortError') return 'השרת לא הגיב בזמן';
    if (err.message.includes('fetch failed')) return 'אין חיבור לשרת';
    const m = err.message.match(/^\[Strapi\] [A-Z]+ \S+ → (\d{3})(?::\s*([\s\S]*))?$/);
    if (!m) return err.message.slice(0, 160);
    const status = Number(m[1]);
    let detail = (m[2] ?? '').trim();
    try {
        detail = String(JSON.parse(detail)?.error?.message ?? detail);
    } catch {
        // גוף שאינו JSON - נשאר כטקסט
    }
    const d = detail ? ` (${detail.slice(0, 160)})` : '';
    if (status === 401) return 'החיבור פג — התנתקו והתחברו מחדש';
    if (status === 403) return `השרת דחה — אין הרשאה${d}`;
    if (status === 404) return 'הרשומה לא נמצאה בשרת';
    if (status === 413) return 'הנתונים גדולים מדי לשרת';
    return `שגיאת שרת ${status}${d}`;
}
