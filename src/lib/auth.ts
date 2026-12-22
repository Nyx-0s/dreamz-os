import type { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { getUserWithAccess } from './rbac';

export const authOptions: NextAuthOptions = {
  session: { strategy: 'jwt' },
  pages: { signIn: '/login' },
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        const email = credentials?.email?.toLowerCase().trim();
        const password = credentials?.password || '';
        if (!email || !password) return null;
        const user = await prisma.user.findUnique({ where: { email } });
        if (!user || !user.passwordHash || user.status !== 'ACTIVE' || user.deletedAt) return null;
        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return null;
        const access = await getUserWithAccess(user.id);
        return access as any;
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = (user as any).id;
        token.roles = (user as any).roles || [];
        token.permissions = (user as any).permissions || [];
        token.mustChangePassword = !!(user as any).mustChangePassword;
        token.name = user.name;
        token.email = user.email;
      } else if (token.id) {
        // Re-read access on every session check so role changes and per-user permission grants
        // (Settings → Users & access) take effect immediately, without waiting for a new sign-in.
        // A deactivated/deleted account loses all roles and permissions straight away.
        const fresh = await getUserWithAccess(token.id as string).catch(() => null);
        if (!fresh || fresh.status !== 'ACTIVE' || fresh.deletedAt) {
          token.roles = [];
          token.permissions = [];
        } else {
          token.roles = fresh.roles;
          token.permissions = fresh.permissions;
          token.mustChangePassword = fresh.mustChangePassword;
          token.name = fresh.name;
          token.email = fresh.email;
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.id;
        (session.user as any).roles = token.roles || [];
        (session.user as any).permissions = token.permissions || [];
        (session.user as any).mustChangePassword = token.mustChangePassword === true;
        session.user.name = token.name as string;
        session.user.email = token.email as string;
      } else if (token.id) {
        // Defensive: unauthenticated sessions must never inherit user data.
        session.user = {
          id: token.id,
          name: token.name as string,
          email: token.email as string,
          roles: token.roles || [],
          permissions: token.permissions || [],
          mustChangePassword: token.mustChangePassword === true,
        } as any;
      }
      return session;
    },
  },
};
