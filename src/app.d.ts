// See https://svelte.dev/docs/kit/types#app.d.ts
import type { DefaultSession } from '@auth/sveltekit';

declare global {
    namespace App {
        // interface Error {}
        interface Locals {
            auth: () => Promise<import('@auth/sveltekit').Session | null>;
            /** "צפה כ…" (viewAs.ts): בצפייה — גולש מחובר (חשבון "גולש לדוגמה", לקריאה בלבד) או אורח */
            viewAs?: { mode: 'member' | 'guest'; name: string; realEmail: string };
            /** בצפייה: הסשן האמיתי של המנהל/ת (להחלפה ולחזרה, /api/view-as) */
            realAuth?: () => Promise<import('@auth/sveltekit').Session | null>;
        }
        interface PageData {
            session?: import('@auth/sveltekit').Session | null;
        }
        // interface PageState {}
        // interface Platform {}
    }
}

// הרחב את טיפוסי Auth.js לכלול שדות מותאמים
declare module '@auth/core/types' {
    interface Session {
        user: {
            id: string;
            provider?: string;
            strapiJwt?: string;
            // app_role של הרשומה המשותפת ב-Strapi, כפי ש-db.ts ממפה אותו.
        // nc_admin = אדמין האתר הזה; neighborhood_admin = רכז שכונה.
        role?: 'user' | 'nc_admin' | 'neighborhood_admin' | 'super_admin';
            neighborhood?: string;
            banned?: boolean;
        } & DefaultSession['user'];
    }
}

declare module '@auth/core/jwt' {
    interface JWT {
        dbUserId?: string;
        provider?: string;
        strapiJwt?: string;
        /** מתי נמשכה תמונת הפרופיל מ-Strapi לאחרונה (userAvatar.ts) */
        avatarAt?: number;
        // app_role של הרשומה המשותפת ב-Strapi, כפי ש-db.ts ממפה אותו.
        // nc_admin = אדמין האתר הזה; neighborhood_admin = רכז שכונה.
        role?: 'user' | 'nc_admin' | 'neighborhood_admin' | 'super_admin';
        neighborhood?: string;
        banned?: boolean;
    }
}

export {};
