import NextAuth, { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      roles: string[];
      permissions: string[];
      mustChangePassword?: boolean;
    } & DefaultSession['user'];
  }

  interface User {
    id: string;
    roles: string[];
    permissions: string[];
    mustChangePassword?: boolean;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    roles: string[];
    permissions: string[];
    mustChangePassword?: boolean;
  }
}
