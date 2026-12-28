<script lang="ts">
    import PageHero from '$lib/components/PageHero.svelte';
    import { teamBySlug } from '$lib/teamsData';

    const team = teamBySlug('technology')!;
</script>

<svelte:head>
    <title>{team.name} - ועדי שכונות ארצי | יוצאים לחירות</title>
    <meta name="description" content={`${team.name} של ועדי השכונות: ${team.desc}`} />
</svelte:head>

<PageHero icon={team.emoji} title={team.name} subtitle={team.desc} gradient="from-violet-900/40 to-purple-900/40" />

<div class="mb-4">
    <a href="/experts" class="text-sm text-amber-400 hover:text-amber-300">→ חזרה לכל הצוותים</a>
</div>

<section class="rounded-2xl bg-white/5 border border-white/10 p-6 md:p-8">
    <p class="text-gray-300">תוכן הצוות יתווסף בקרוב.</p>
</section>
