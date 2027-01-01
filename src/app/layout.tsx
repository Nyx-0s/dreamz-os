import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Space_Grotesk, IBM_Plex_Mono } from 'next/font/google';
import { Providers } from '@/components/providers';
import { PassportPreloader } from '@/components/passport-preloader';

const sans = Space_Grotesk({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400','500'], variable: '--font-mono', display: 'swap' });

export const metadata: Metadata = {
  title: 'Dreamz OS',
  description: 'Dreamz Power internal operating system and CRM',
};

// Responsive viewport: follow the device width, never disable pinch-zoom, and let the
// layout extend under notches / rounded corners (safe areas are handled in globals.css).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0c1220',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="font-sans">
        <PassportPreloader />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
