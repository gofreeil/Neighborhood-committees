import type { RequestHandler } from './$types';
import { getStrapiMe } from '$lib/server/strapiClient';
import { memberAccount } from '$lib/server/viewAsAuth';
import { myAvatarResponse } from '$lib/server/userAvatar';

/**
 * GET /api/me/avatar — תמונת פרופיל שהועלתה ידנית של המשתמש המחובר (ראה userAvatar.ts).
 * "צפה כגולש מחובר" (viewAs.ts) — התמונה של חשבון "גולש לדוגמה" (בטוקן השרת), לא של המנהל/ת.
 */
export const GET: RequestHandler = async ({ locals }) => {
    if (locals.viewAs) {
        const u = locals.viewAs.mode === 'member' ? await memberAccount() : null;
        return myAvatarResponse(u?.avatar_url);
    }
    const session = await locals.auth();
    const jwt = (session?.user as { strapiJwt?: string } | undefined)?.strapiJwt;
    const me = jwt ? await getStrapiMe(jwt) : null;
    return myAvatarResponse(me?.avatar_url);
};
