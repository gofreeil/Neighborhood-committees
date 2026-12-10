<script lang="ts">
    import PageHero from '$lib/components/PageHero.svelte';
    import FormFeedback from '$lib/components/FormFeedback.svelte';
    import { enhance } from '$app/forms';
    import { formDraft, clearDraft, resumeDraft } from '$lib/formDraft';
    import { createFormUx, trimmedProblem } from '$lib/formUx.svelte';

    let { data, form } = $props();

    const categories = ['רהיטים', 'מוצרי חשמל', 'ילדים וצעצועים', 'כלי בית', 'ספרים', 'ספורט', 'גינה', 'שונות'];

    // טיוטה אוטומטית — יציאה מהדף או רענון לא מוחקים את מה שהוקלד
    const DRAFT_KEY = 'nc-marketplace-add';

    // בדיקה משלנו (הבועה של הדפדפן לא מוצגת בדפדפני-פנים), משוב ליד הכפתור, כפתור שמשתחרר תמיד
    const ux = createFormUx({
        feedbackId: 'marketplace-feedback',
        extraCheck: (f) => ['title', 'phone'].map((n) => trimmedProblem(f, n)).filter((p): p is string => !!p),
        // פורסם — הטיוטה המקומית סיימה את תפקידה (מנקים לפני הניווט)
        onResult: (result) => {
            if (result.type === 'redirect' || result.type === 'success') clearDraft(DRAFT_KEY);
        },
    });
    const feedbackMessage = $derived(ux.netError || (ux.problems.length || ux.submitting ? '' : (form?.error ?? '')));
    let draftRestored = $state(false);

    // ערכי השדות ב-bind:value ולא ב-defaultValue: ב-Svelte של הריפו (5.55) defaultValue לא נכנס
    // ל-HTML שמגיע מהשרת, ובלי JS (או בלחיצה לפני ההידרציה) השדות חזרו ריקים אחרי שליחה שנכשלה.
    // פרטי המוכר מהפרופיל נגזרים בשני שלבים, כדי שרענון נתוני הדף לא ידרוס את מה שהוקלד.
    let title = $derived(form?.values?.title ?? '');
    let price = $derived(form?.values?.priceRaw ?? '');
    let category = $derived(form?.values?.productCategory ?? categories[0]);
    let description = $derived(form?.values?.description ?? '');
    let phone = $derived(form?.values?.phone ?? '');
    const nameInit = $derived(form?.values?.sellerName ?? data.name ?? '');
    const cityInit = $derived(form?.values?.city ?? data.city ?? '');
    const hoodInit = $derived(form?.values?.neighborhood ?? data.neighborhood ?? '');
    let sellerName = $derived(nameInit);
    let city = $derived(cityInit);
    let neighborhood = $derived(hoodInit);

    function discardDraft() {
        clearDraft(DRAFT_KEY);
        resumeDraft(DRAFT_KEY);
        // טופס ריק: השדות מתרוקנים ופרטי המוכר חוזרים לאלה שבפרופיל (form.reset() היה מרוקן גם אותם)
        title = '';
        price = '';
        category = categories[0];
        description = '';
        phone = '';
        sellerName = data.name ?? '';
        city = data.city ?? '';
        neighborhood = data.neighborhood ?? '';
        draftRestored = false;
    }
</script>

<svelte:head><title>פרסום מוצר - ועדי שכונות ארצי | יוצאים לחירות</title></svelte:head>

<PageHero
    icon="🏷️"
    title="פרסום מוצר למכירה"
    subtitle="פרסום חינם לשכנים. המוצר יופיע מיד בלוח."
    gradient="from-emerald-900/40 to-teal-900/40"
/>

{#if draftRestored}
    <div class="max-w-2xl mx-auto mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-900/20 px-4 py-3 text-sm text-emerald-100">
        <span class="font-bold">💾 שחזרנו את מה שמילאת קודם — הטופס ממשיך מהמקום שעצרת.</span>
        <button type="button" onclick={discardDraft}
            class="rounded-full border border-emerald-400/50 bg-emerald-900/50 px-3 py-1 text-xs font-bold hover:bg-emerald-800/60">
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
        <label for="title" class="block text-sm text-gray-300 mb-1.5">שם המוצר <span class="text-red-400">*</span></label>
        <input id="title" name="title" type="text" required maxlength="120"
            bind:value={title}
            placeholder="לדוגמה: ספה תלת מושבית - כמעט חדשה"
            class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500" />
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
            <label for="price" class="block text-sm text-gray-300 mb-1.5">מחיר (₪) <span class="text-red-400">*</span></label>
            <input id="price" name="price" type="text" inputmode="decimal" autocomplete="off" maxlength="20" required
                bind:value={price}
                placeholder="450"
                class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500" />
        </div>
        <div>
            <label for="product_category" class="block text-sm text-gray-300 mb-1.5">קטגוריה</label>
            <select id="product_category" name="product_category" bind:value={category}
                class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-emerald-500">
                {#each categories as c}
                    <option value={c} class="bg-gray-900">{c}</option>
                {/each}
            </select>
        </div>
    </div>

    <div>
        <label for="description" class="block text-sm text-gray-300 mb-1.5">תיאור</label>
        <textarea id="description" name="description" rows="4" maxlength="1000" bind:value={description}
            placeholder="מצב המוצר, סיבת המכירה, פרטים נוספים..."
            class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500 resize-none"></textarea>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
            <label for="seller_name" class="block text-sm text-gray-300 mb-1.5">שם המוכר</label>
            <input id="seller_name" name="seller_name" type="text" maxlength="60"
                bind:value={sellerName}
                placeholder="השם שיוצג לקונים"
                class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500" />
        </div>
        <div>
            <label for="phone" class="block text-sm text-gray-300 mb-1.5">טלפון ליצירת קשר <span class="text-red-400">*</span></label>
            <input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" required
                bind:value={phone}
                placeholder="050-1234567"
                class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500" />
        </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
            <label for="city" class="block text-sm text-gray-300 mb-1.5">עיר</label>
            <input id="city" name="city" type="text" maxlength="60"
                bind:value={city}
                placeholder="עיר"
                class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500" />
        </div>
        <div>
            <label for="neighborhood" class="block text-sm text-gray-300 mb-1.5">שכונה</label>
            <input id="neighborhood" name="neighborhood" type="text" maxlength="60"
                bind:value={neighborhood}
                placeholder="שכונה"
                class="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500" />
        </div>
    </div>

    <FormFeedback id="marketplace-feedback" title="המוצר עדיין לא פורסם" problems={ux.problems} message={feedbackMessage} />

    <div class="flex gap-3 pt-2">
        <button type="submit" disabled={ux.submitting}
            class="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold hover:scale-105 transition-transform disabled:opacity-50 disabled:hover:scale-100">
            {ux.submitting ? 'מפרסם...' : '+ פרסם מוצר'}
        </button>
        <a href="/marketplace" class="px-6 py-2.5 rounded-xl bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 transition-colors">
            ביטול
        </a>
    </div>
</form>
