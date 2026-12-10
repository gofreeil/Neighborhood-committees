<script lang="ts">
    import PageHero from '$lib/components/PageHero.svelte';
    import FormFeedback from '$lib/components/FormFeedback.svelte';
    import { enhance } from '$app/forms';
    import { formDraft, clearDraft, resumeDraft } from '$lib/formDraft';
    import { createFormUx, trimmedProblem } from '$lib/formUx.svelte';

    let { data, form } = $props();

    // טיוטה אוטומטית — דיון שנכתב ולא נשלח לא הולך לאיבוד ביציאה מהדף
    const DRAFT_KEY = 'nc-discussion-new';

    // בדיקה משלנו (הבועה של הדפדפן לא מוצגת בדפדפני-פנים), משוב ליד הכפתור, כפתור שמשתחרר תמיד
    const ux = createFormUx({
        feedbackId: 'discussion-feedback',
        extraCheck: (f) => [trimmedProblem(f, 'title', 8)].filter((p): p is string => !!p),
        onResult: (result) => {
            if (result.type === 'redirect' || result.type === 'success') clearDraft(DRAFT_KEY);
        },
    });
    const feedbackMessage = $derived(ux.netError || (ux.problems.length || ux.submitting ? '' : (form?.error ?? '')));
    let draftRestored = $state(false);

    // ערכי השדות ב-bind:value ולא ב-defaultValue: ב-Svelte של הריפו (5.55) defaultValue לא נכנס
    // ל-HTML שמגיע מהשרת, ובלי JS (או בלחיצה לפני ההידרציה) השדות חזרו ריקים אחרי שליחה שנכשלה.
    // השם מהפרופיל נגזר בשני שלבים, כדי שרענון נתוני הדף לא ידרוס את מה שהוקלד.
    let title = $derived(form?.title ?? '');
    const authorInit = $derived(form?.author ?? data.author ?? '');
    let author = $derived(authorInit);

    function discardDraft() {
        clearDraft(DRAFT_KEY);
        resumeDraft(DRAFT_KEY);
        // טופס ריק: בלי כותרת, והשם חוזר לזה שבפרופיל (form.reset() היה מרוקן גם אותו)
        title = '';
        author = data.author ?? '';
        draftRestored = false;
    }
</script>

<svelte:head><title>פתיחת דיון חדש - ועדי שכונות ארצי | יוצאים לחירות</title></svelte:head>

<PageHero
    icon="💬"
    title="פתיחת דיון חדש"
    subtitle="נסחו שאלה או נושא לדיון פתוח עם ועדי שכונות מכל הארץ."
    gradient="from-purple-900/40 to-indigo-900/40"
/>

{#if draftRestored}
    <div class="max-w-2xl mx-auto mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-purple-500/40 bg-purple-900/20 px-4 py-3 text-sm text-purple-100">
        <span class="font-bold">💾 שחזרנו את מה שכתבת קודם — הטופס ממשיך מהמקום שעצרת.</span>
        <button type="button" onclick={discardDraft}
            class="rounded-full border border-purple-400/50 bg-purple-900/50 px-3 py-1 text-xs font-bold hover:bg-purple-800/60">
            התחל מטופס ריק
        </button>
    </div>
{/if}

<form
    method="POST"
    dir="rtl"
    novalidate
    class="max-w-2xl mx-auto space-y-4"
    use:formDraft={{ key: DRAFT_KEY, onRestore: () => (draftRestored = true) }}
    use:enhance={ux.enhance}
>
    <div>
        <label for="title" class="block text-sm text-gray-300 mb-1.5">נושא הדיון <span class="text-red-400">*</span></label>
        <input id="title" name="title" type="text" required minlength="8" maxlength="160"
            bind:value={title}
            placeholder="לדוגמה: איך מתמודדים עם בנייה ללא היתר ברחוב הראשי?"
            class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-purple-500" />
    </div>

    <div>
        <label for="author" class="block text-sm text-gray-300 mb-1.5">מפרסם/ת</label>
        <input id="author" name="author" type="text" maxlength="80"
            bind:value={author}
            placeholder="השם שיוצג לצד הדיון"
            class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-purple-500" />
    </div>

    <FormFeedback id="discussion-feedback" title="הדיון עדיין לא נפתח" problems={ux.problems} message={feedbackMessage} />

    <div class="flex gap-3 pt-2">
        <button type="submit" disabled={ux.submitting}
            class="px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white font-bold hover:scale-105 transition-transform disabled:opacity-50 disabled:hover:scale-100">
            {ux.submitting ? 'פותח...' : '+ פתח דיון'}
        </button>
        <a href="/discussions" class="px-6 py-2.5 rounded-xl bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 transition-colors">
            ביטול
        </a>
    </div>
</form>
