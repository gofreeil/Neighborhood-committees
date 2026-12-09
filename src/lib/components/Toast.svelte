<script lang="ts">
    // מציג את ההודעות הצפות של $lib/toast. יושב פעם אחת ב-layout.
    import { toasts, dismissToast } from '$lib/toast.svelte';
</script>

{#if toasts.list.length}
    <div class="toast-stack" dir="rtl">
        {#each toasts.list as t (t.id)}
            <div class="toast" role="alert">
                <span class="toast-text">⚠️ {t.text}</span>
                <button type="button" class="toast-close" onclick={() => dismissToast(t.id)} aria-label="סגור הודעה">✕</button>
            </div>
        {/each}
    </div>
{/if}

<style>
    .toast-stack {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 1rem;
        z-index: 120;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.5rem;
        padding: 0 0.75rem;
        pointer-events: none;
    }
    .toast {
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        max-width: 32rem;
        width: 100%;
        padding: 0.75rem 1rem;
        border-radius: 0.9rem;
        border: 1px solid rgba(239, 68, 68, 0.55);
        background: rgba(69, 10, 10, 0.95);
        color: #fecaca;
        font-size: 0.9rem;
        font-weight: 700;
        line-height: 1.4;
        box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.6);
    }
    .toast-text {
        flex: 1;
    }
    .toast-close {
        flex-shrink: 0;
        width: 1.6rem;
        height: 1.6rem;
        border-radius: 999px;
        background: rgba(0, 0, 0, 0.35);
        color: rgba(255, 255, 255, 0.9);
        font-size: 0.75rem;
        cursor: pointer;
    }
</style>
