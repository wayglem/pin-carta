import NextAuth from 'next-auth';
import Google from 'next-auth/providers/google';
import { upsertUser } from '@/server/repositories/users';

export const { handlers, auth, signIn, signOut } = NextAuth({
    providers: [
        Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        }),
    ],
    session: { strategy: 'jwt' },
    callbacks: {
        async signIn({ user }) {
            if (user?.email) {
                try {
                    await upsertUser({ email: user.email, name: user.name ?? null, image: user.image ?? null });
                } catch (e) {
                    console.error('Failed to upsert user during signIn', e);
                }
                return true;
            }
            return false;
        },
        async jwt({ token }) {
            // token.email already present; nothing special needed
            return token;
        },
        async session({ session, token }) {
            if (token?.email && session.user) {
                session.user.email = token.email as string;
            }
            return session;
        },
    },
});
