<script lang="ts">
    // תיבת המשוב של טופס — יושבת ליד כפתור השליחה, ולא בראש הדף.
    // שגיאה בראש הדף (או ליד שדה שנגלל החוצה) = "לחצתי ולא קרה כלום".
    // גוללים אליה אחרי כל כשל (ראו scrollToFeedback ב-formUx).
    import type { Snippet } from 'svelte';

    let {
        id,
        title = 'הפעולה עדיין לא נשלחה',
        problems = [],
        message = '',
        children
    }: {
        id: string;
        title?: string;
        /** מה חסר / לא תקין, משפט לכל שדה */
        problems?: string[];
        /** הודעת שרת או תקלת רשת */
        message?: string;
        /** פעולה שמציעים למשתמש (למשל כפתור "להתחברות") */
        children?: Snippet;
    } = $props();
</script>

{#if problems.length || message}
    <div
        {id}
        role="alert"
        class="rounded-xl border border-red-500/40 bg-red-900/25 p-4 text-sm leading-relaxed text-red-200"
    >
        <p class="font-black">⚠️ {title}</p>
        {#if problems.length}
            <ul class="mt-1 list-inside list-disc">
                {#each problems as p, i (i)}<li>{p}</li>{/each}
            </ul>
        {/if}
        {#if message}<p class="mt-1">{message}</p>{/if}
        {#if children}<div class="mt-2">{@render children()}</div>{/if}
    </div>
{/if}

<style>
    /* הבהוב תיבה שחסר בה סימון (אישור תנאים) — מוחל מ-formUx.flashElement */
    :global(.flash-attention) {
        animation: flash-attention 0.8s ease-in-out 4;
        border-radius: 0.75rem;
    }
    @keyframes flash-attention {
        0%, 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); }
        50% { box-shadow: 0 0 0 4px rgba(245, 158, 11, 0.85); background: rgba(245, 158, 11, 0.18); }
    }
</style>
