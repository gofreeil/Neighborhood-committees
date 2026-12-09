// ============================================================
// formUx — טופס שלא משאיר את המשתמש עם "לחצתי ולא קרה כלום"
//
// הלקח (index, 2026-12-09): ארבע סיבות פעלו יחד.
//   1. בועת האימות של הדפדפן (`required`) לא מוצגת בדפדפני-פנים של וואטסאפ
//      וטלגרם — ושם נפתחים רוב הקישורים שלנו. הלחיצה לא הגיעה לשרת בכלל.
//   2. ההודעה נכתבה בראש הדף, מחוץ למסך.
//   3. תקלת רשת (או בקשה שהשרת חתך) לא נתפסה: SvelteKit מרנדר דף שגיאה, והטופס
//      שמולא נמחק; והכפתור נשאר נעול.
//   4. ביומן לא היה אפשר לדעת מה נשלח (ראו server/writeGuard.ts).
//
// כאן: בדיקת שדות משלנו במקום הבועה (`novalidate` על הטופס), רשימת מה שחסר
// בתיבה אחת ליד הכפתור (גוללים אליה), הכפתור משתחרר תמיד (finally), ותקלת רשת
// מציגה הודעה בלי למחוק את הטופס.
//
// שימוש:  const ux = createFormUx({ feedbackId: 'x-feedback' });
//         <form novalidate use:enhance={ux.enhance}> ... <FormFeedback id="x-feedback" .../>
// ============================================================

import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '@sveltejs/kit';

export type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** הודעת תקלת רשת — מה קרה, שהטופס שמור, ומה לעשות */
export const NET_ERROR =
    'השליחה לא הגיעה לשרת (תקלת רשת, או שהשרת לא ענה). מה שמילאתם נשמר בטופס — נסו שוב בעוד רגע.';

/** שדות שלא עוברים את בדיקות הדפדפן. לא `:invalid` לבד — הוא תופס גם form ו-fieldset. */
export function invalidFields(form: HTMLFormElement | null | undefined): FormField[] {
    return [...(form?.querySelectorAll<FormField>('input:invalid, select:invalid, textarea:invalid') ?? [])];
}

/** שם קצר לשדה: aria-label, אחרת ה-<label> שלו (בלי כוכבית החובה), אחרת ה-placeholder/name */
export function fieldLabel(el: FormField): string {
    const aria = el.getAttribute('aria-label');
    if (aria) return aria.trim();
    const byFor = el.id ? el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    const lab = byFor ?? el.closest('label');
    const raw = (lab?.textContent ?? '').replace(/[* ]/g, ' ').replace(/\s+/g, ' ').trim();
    // תווית ארוכה (טקסט עזר בתוך ה-label) — מקצרים לחלק הראשון
    if (raw) return raw.length > 40 ? raw.slice(0, 40).trim() + '…' : raw;
    return el.getAttribute('placeholder')?.trim() || el.name || 'שדה חובה';
}

/** המשפט שמופיע ברשימה: איזה שדה, ומה לא בסדר בו */
export function describeInvalid(el: FormField): string {
    const label = fieldLabel(el);
    const v = el.validity;
    if (v.valueMissing) return `${label} — חסר`;
    if (v.typeMismatch) {
        return `${label} — ${el instanceof HTMLInputElement && el.type === 'email' ? 'כתובת אימייל לא תקינה' : 'הערך לא תקין'}`;
    }
    if (v.tooShort) return `${label} — קצר מדי (לפחות ${(el as HTMLInputElement).minLength} תווים)`;
    if (v.tooLong) return `${label} — ארוך מדי`;
    if (v.rangeUnderflow || v.rangeOverflow || v.badInput) return `${label} — ערך לא תקין`;
    return `${label} — לא תקין`;
}

/**
 * שדה שמכיל רק רווחים עובר את `required` ו-`minlength` של הדפדפן, והשרת (שעושה trim)
 * דוחה אותו — בדיקה אחרי trim. מחזיר משפט בעברית, או null אם השדה תקין (או שהדפדפן
 * כבר דיווח עליו, כדי שלא יופיע פעמיים). שדה אופציונלי ריק תקין.
 */
export function trimmedProblem(form: HTMLFormElement, name: string, min = 1): string | null {
    const el = form.elements.namedItem(name);
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return null;
    if (!el.validity.valid) return null;
    const n = el.value.trim().length;
    if (n >= min || (n === 0 && !el.required)) return null;
    return n === 0 ? `${fieldLabel(el)} — חסר` : `${fieldLabel(el)} — קצר מדי (לפחות ${min} תווים)`;
}

/** גולל אל תיבת המשוב כדי שתהיה בטווח הראייה, ליד הכפתור שנלחץ */
export function scrollToFeedback(id: string): void {
    document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/** גולל לתיבת אישור תנאים ומהבהב אותה (כתום), כדי שהמשתמש יסמן */
export function flashElement(el: Element | null | undefined): void {
    const row = el?.closest('label') ?? el;
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.remove('flash-attention');
    void (row as HTMLElement).offsetWidth; // מאפס את האנימציה אם כבר רצה
    row.classList.add('flash-attention');
    setTimeout(() => row.classList.remove('flash-attention'), 3200);
}

export interface FormUxOptions {
    /** id של תיבת המשוב ליד הכפתור — אליו גוללים */
    feedbackId: string;
    /**
     * בדיקות נוספות מעבר לדפדפן (סיסמאות שלא תואמות וכו'). מחזיר משפטים
     * בעברית פשוטה: מה לא בסדר ומה לעשות. ריק = תקין.
     */
    extraCheck?: (form: HTMLFormElement) => string[];
    /** מה לעשות עם שדה שנכשל בבדיקה — ברירת מחדל: להתמקד בראשון */
    focusFirst?: boolean;
    /** reset של הטופס אחרי הצלחה בלי redirect (ברירת מחדל: false — הערכים נשארים) */
    reset?: boolean;
    /** נקרא עם תוצאת השרת לפני שהדף מתעדכן (למשל ניקוי טיוטה אחרי הצלחה) */
    onResult?: (result: ActionResult) => void;
    /**
     * תוצאה שהטופס מטפל בה בעצמו במקום `update()` (למשל התחברות אחרי הרשמה).
     * מחזיר true = טופל, ואז הכפתור נשאר נעול עד שהמטפל משחרר אותו
     * (`fail` / `setSubmitting(false)`) או עד שהדף עובר הלאה.
     */
    takeOver?: (result: ActionResult, ux: FormUxApi) => boolean | Promise<boolean>;
    /** נקרא אחרי שהדף התעדכן בכשל שרת (failure), למשל כדי לפתוח מחדש מצב עריכה */
    onFailure?: (data: Record<string, unknown> | undefined) => void;
}

/** מה שהטופס חושף למי שמטפל בתוצאה בעצמו (takeOver) */
export interface FormUxApi {
    readonly submitting: boolean;
    readonly problems: string[];
    readonly netError: string;
    /** מנקה את ההודעות (למשל כשפותחים מחדש טופס שנסגר) */
    clear(): void;
    /** הודעת כשל מבחוץ (למשל signIn שנכשל אחרי הצלחת השרת); משחרר את הכפתור */
    fail(message: string): void;
    /** נועל/משחרר את הכפתור מבחוץ */
    setSubmitting(v: boolean): void;
}

/**
 * מצב ושליטה לטופס אחד. `submitting` / `problems` / `netError` ריאקטיביים;
 * `enhance` מחברים ל-`use:enhance`.
 */
export function createFormUx(opts: FormUxOptions): FormUxApi & { enhance: SubmitFunction } {
    let submitting = $state(false);
    let problems = $state<string[]>([]);
    let netError = $state('');

    const enhance: SubmitFunction = ({ cancel, formElement, submitter }) => {
        // שליחה כבר בדרך (Enter בשדה, לחיצה חוזרת) — לא שולחים שוב
        if (submitting) return cancel();

        // בדיקה משלנו, במקום הבועה של הדפדפן שלא מוצגת בדפדפני-פנים.
        // כפתור עם formnovalidate (למשל "שלחו שוב מייל אישור") לא צריך את שאר השדות.
        const skip = submitter?.hasAttribute('formnovalidate') ?? false;
        const bad = skip ? [] : invalidFields(formElement);
        const extra = skip ? [] : (opts.extraCheck?.(formElement) ?? []);
        if (bad.length || extra.length) {
            problems = [...bad.map(describeInvalid), ...extra];
            netError = '';
            cancel();
            tick().then(() => {
                scrollToFeedback(opts.feedbackId);
                if (opts.focusFirst !== false) bad[0]?.focus({ preventScroll: true });
            });
            return;
        }

        problems = [];
        netError = '';
        submitting = true;

        return async ({ result, update }) => {
            let handled = false;
            try {
                // תקלת רשת / בקשה שנחתכה / שרת שלא ענה: לא מרנדרים דף שגיאה
                // (הוא מוחק את מה שמולא) — הודעה ליד הכפתור והטופס נשאר מלא.
                if (result.type === 'error') {
                    console.warn('[formUx] submit error result:', result.status, result.error?.message ?? '');
                    netError = NET_ERROR;
                    return;
                }
                handled = (await opts.takeOver?.(result, api)) ?? false;
                if (handled) return;
                opts.onResult?.(result);
                await update({ reset: opts.reset ?? false });
            } catch (e) {
                console.warn('[formUx] update failed:', e);
                netError = NET_ERROR;
                handled = false;
            } finally {
                // הכפתור לעולם לא נתקע — אלא אם המטפל לקח אותו בכוונה (ניווט בדרך)
                if (!handled) submitting = false;
            }
            // כשל ולידציה/שרת: ההודעה מוצגת ליד הכפתור — מוודאים שהיא בטווח הראייה
            if (result.type === 'failure') {
                await tick();
                scrollToFeedback(opts.feedbackId);
                opts.onFailure?.(result.data);
            }
        };
    };

    const api: FormUxApi & { enhance: SubmitFunction } = {
        enhance,
        get submitting() { return submitting; },
        get problems() { return problems; },
        get netError() { return netError; },
        clear() { problems = []; netError = ''; },
        fail(message: string) { netError = message; submitting = false; },
        setSubmitting(v: boolean) { submitting = v; },
    };
    return api;
}
