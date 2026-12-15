import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAd, isAdOwner, updateAdContent, normalizeLanding } from '$lib/server/adsStore';
import { ownerCandidateKeys } from '$lib/server/ownership';
import { notifyAdminsAdEdited } from '$lib/server/adsNotify';
import { resolveRole } from '$lib/server/adsAdmin';
import { adPayloadIssue } from '$lib/server/adBudget';
import { lens } from '$lib/server/writeGuard';

// התמונה הייעודית לנייד של מודעה, לבעלים/אדמין בלבד - נמשכת כש"ערוך"
// טוען את המודעה לבונה. היא לא נשלחת בנתוני הדף של דשבורד הנכס, ונתיב
// התמונות הציבורי (/api/ad-image) מגיש מאושרות בלבד - כאן גם ממתינה נטענת.
export const GET: RequestHandler = async ({ params, url, locals }) => {
    const session = await locals.auth();
    if (!session?.user) throw error(401, 'צריך להתחבר');
    if (url.searchParams.get('part') !== 'mobile') throw error(400, 'part לא נתמך');

    const ad = await getAd(params.id);
    if (!ad) throw error(404, 'הפרסומת לא נמצאה');
    if (!isAdOwner(ownerCandidateKeys(session.user), ad) && (await resolveRole(session)) === null) {
        throw error(403, 'אין לך הרשאה לפרסומת הזו');
    }
    return json(
        { mobileImage: ad.mobileImage, mobileImageFit: ad.mobileImageFit },
        { headers: { 'cache-control': 'private, no-store' } },
    );
};

// עריכה מחדש של מודעה קיימת בידי המפרסם שהעלה אותה (דשבורד הנכס →
// הבונה → שלב השליחה), או בידי אדמין (מסך ניהול הפרסומות → "ערוך").
// תוכן בלבד: הסטטוס, התוקף, המסלול והתשלום נשארים כפי שהאדמין קבע,
// ורק edited_at מתעדכן.
export const PUT: RequestHandler = async ({ params, request, locals }) => {
    const session = await locals.auth();
    if (!session?.user) throw error(401, 'צריך להתחבר כדי לערוך פרסומת');

    const ad = await getAd(params.id);
    if (!ad) throw error(404, 'הפרסומת לא נמצאה');
    if (!isAdOwner(ownerCandidateKeys(session.user), ad) && (await resolveRole(session)) === null) {
        throw error(403, 'אין לך הרשאה לערוך את הפרסומת הזו');
    }

    let payload: any;
    try {
        payload = await request.json();
    } catch {
        throw error(400, 'גוף הבקשה חייב להיות JSON תקין');
    }
    // פרסומת מוכנה (תמונה גמורה מהמפרסם): הטקסט בתוך התמונה, אין סלוגן לדרוש
    const readyMade = payload?.adStyle?.readyMade === true;
    const required = readyMade
        ? ['title', 'mainImage', 'gradient']
        : ['title', 'subtitle', 'mainImage', 'gradient'];
    for (const k of required) {
        if (!payload?.[k] || typeof payload[k] !== 'string') {
            throw error(400, `חסר שדה: ${k}`);
        }
    }
    if (!payload.landing || typeof payload.landing !== 'object') {
        throw error(400, 'חסר אובייקט landing');
    }

    // אכיפת התקרות גם בשרת — הבילדר אוכף בצד הלקוח, אבל בקשה ישירה עוקפת אותו
    const weightIssue = adPayloadIssue(payload);
    if (weightIssue) throw error(413, weightIssue);

    try {
        await updateAdContent(params.id, {
            title: payload.title,
            subtitle: payload.subtitle,
            hoverText: payload.hoverText ?? '',
            cta: payload.cta ?? '',
            gradient: payload.gradient,
            logo: payload.logo ?? '',
            mainImage: payload.mainImage,
            mainImageFit: payload.mainImageFit,
            // תמונה ייעודית לנייד (לא חובה) - פרסומת-הביניים מציגה אותה במקום הראשית
            mobileImage: typeof payload.mobileImage === 'string' ? payload.mobileImage : undefined,
            mobileImageFit: payload.mobileImageFit,
            // העיצוב שנקבע בבילדר נשמר גם בעריכה — בלעדיו עריכת טקסט
            // הייתה מאפסת את מיקום הלוגו, גובה הרצועה וצבע הכותרת
            adStyle: payload.adStyle,
            landing: normalizeLanding(payload.landing),
        });
    } catch (err) {
        // מה נשלח (אורכי שדות, בלי תוכן) - בלעדיו אי אפשר לדעת מה הפיל את העריכה
        console.error('ads PUT failed:', err instanceof Error ? err.message.slice(0, 400) : err, '| id:', params.id, '| sent:', JSON.stringify(lens(payload)));
        // תקרת koa-body של Strapi (~1MB) — שגיאה שהמפרסם יכול לתקן בעצמו
        if (err instanceof Error && err.message.includes('→ 413')) {
            throw error(413, 'התמונות כבדות מדי — הקטינו תמונה ונסו שוב');
        }
        throw error(502, 'העדכון נכשל — נסו שוב בעוד רגע');
    }

    // העריכה לא עוברת אישור (מודעה מאושרת מתעדכנת באתר מיד) — הצוות חייב
    // לדעת עליה. best-effort: כשל בהתראה לא מפיל את העריכה.
    if (isAdOwner(ownerCandidateKeys(session.user), ad)) {
        await notifyAdminsAdEdited({
            adTitle: payload.title,
            previousTitle: ad.title,
            status: ad.status,
            editorName: session.user.name,
            editorEmail: session.user.email,
        });
    }

    return json({ ok: true, id: params.id, status: ad.status });
};
