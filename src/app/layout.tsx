import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';

const manrope = localFont({
  src: '../../public/fonts/manrope-latin.woff2',
  variable: '--font-manrope',
  weight: '400 800',
  display: 'swap',
});

const fraunces = localFont({
  src: '../../public/fonts/fraunces-latin.woff2',
  variable: '--font-fraunces',
  weight: '400 600',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'BELLA — Votre peau, comprise et suivie',
    template: '%s · BELLA',
  },
  description:
    'BELLA est une plateforme indépendante de suivi de la peau : profil cutané, routine personnalisée, scan visage explicable, analyse de cosmétiques et d’aliments, assistant IA et suivi dans le temps.',
  applicationName: 'BELLA',
  authors: [{ name: 'BELLA' }],
  robots: { index: true, follow: true },
  icons: {
    icon: '/favicon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#f6f2ea',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${manrope.variable} ${fraunces.variable}`}>
      <body>{children}</body>
    </html>
  );
}
