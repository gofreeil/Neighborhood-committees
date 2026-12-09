// ============================================================
// toast — הודעה צפה קצרה, גלויה בכל מקום בדף (fixed), גם כשהמשתמש גלל.
//
// לפעולה בלחיצה אחת שאין לה טופס ואין לה "ליד מה" להציג שגיאה (הצבעה,
// אישור הגעה, הצטרפות למאבק): כשהיא נכשלת המשתמש חייב לראות את זה, אחרת
// הכפתור פשוט חוזר למצבו ו"לא קרה כלום". ההודעה מוצגת ע"י Toast.svelte
// שיושב ב-layout. נקרא רק מהדפדפן.
// ============================================================

export interface ToastItem {
    id: number;
    text: string;
}

let items = $state<ToastItem[]>([]);
let seq = 0;

export const toasts = {
    get list(): ToastItem[] {
        return items;
    }
};

export function dismissToast(id: number): void {
    items = items.filter((t) => t.id !== id);
}

/** מציג הודעה ל-`ms` מילישניות (ברירת מחדל 7 שניות). הודעה זהה שכבר מוצגת לא מוכפלת. */
export function toast(text: string, ms = 7000): void {
    if (items.some((t) => t.text === text)) return;
    const id = ++seq;
    items = [...items, { id, text }];
    setTimeout(() => dismissToast(id), ms);
}
