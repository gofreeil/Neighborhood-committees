import { goto } from '$app/navigation';
import { withIntent } from '$lib/authIntent';
import { toast } from '$lib/toast.svelte';

export interface ToggleResponse { active: boolean; choice: string }

const FAILED = 'הפעולה לא נשמרה (תקלה זמנית בשרת או ברשת). נסו שוב בעוד רגע.';

/**
 * שולח toggle מעורבות לשרת. אם המשתמש לא מחובר - מפנה להתחברות.
 * מחזיר את המצב החדש, או null אם הופנה להתחברות / נכשל. כשל מוצג למשתמש
 * בהודעה צפה — בלי זה הכפתור פשוט חוזר למצבו ו"לא קרה כלום".
 */
export async function toggleEngagement(
    kind: 'rsvp' | 'join' | 'vote' | 'letter',
    target: string,
    choice = '',
    redirectAfterLogin = '/',
): Promise<ToggleResponse | null> {
    try {
        const res = await fetch('/api/engagement', {
            method:  'POST',
            headers: { 'Content-Type': 'application/json' },
            body:    JSON.stringify({ kind, target, choice }),
        });
        if (res.status === 401) {
            // intent: מסך הפתיחה אחרי ההרשמה יציג "כעת תועבר לבקשתך — <הצבעה/הצטרפות...>"
            goto(`/login?redirect=${encodeURIComponent(withIntent(redirectAfterLogin, kind))}`);
            return null;
        }
        const data = await res.json();
        if (!data.success) {
            console.warn('[engagement] server refused:', kind, res.status, data?.message);
            // 403 מגיע עם הסבר מהשרת (למשל צפייה "התחבר כ…", שהיא לקריאה בלבד) — מציגים אותו ולא "תקלה זמנית"
            toast(res.status === 403 && data?.message ? data.message : FAILED);
            return null;
        }
        return { active: data.active, choice: data.choice };
    } catch (e) {
        console.warn('[engagement] request failed:', kind, e);
        toast(FAILED);
        return null;
    }
}
