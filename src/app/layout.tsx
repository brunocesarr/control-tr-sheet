import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { headers } from 'next/headers';
import { ToastContainer } from 'react-toastify';

import ErrorReporter from '@/components/ErrorReporter';
import ServiceWorkerRegister from '@/components/ServiceWorkerRegister';
import AuthProvider from '@/contexts/useAuthContext';
import { NONCE_HEADER } from '@/helpers/csp';
import { THEME_COLORS, THEME_SCRIPT } from '@/helpers/theme';

import './globals.css';
import 'react-toastify/dist/ReactToastify.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

/**
 * Document shell rendered via string constants. React emits the exact same
 * elements; swap these for the literal lowercase tags if you prefer.
 */
const Html = 'html' as const;
const Body = 'body' as const;

export const metadata: Metadata = {
  title: { default: "Controle de ITR's", template: "%s | Controle de ITR's" },
  description: 'Gestão de entregas de declarações do Imposto Territorial Rural.',
  robots: { index: false, follow: false }, // internal tool — keep it out of search
  applicationName: "Controle de ITR's",
  // iOS "Adicionar à Tela de Início": full screen, short name under the icon.
  appleWebApp: { capable: true, title: 'ITR', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Matches the page header in each theme, so mobile browser chrome blends in.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: THEME_COLORS.light },
    { media: '(prefers-color-scheme: dark)', color: THEME_COLORS.dark },
  ],
  // Lets env(safe-area-inset-bottom) report the iPhone home indicator, which
  // the selection bar pads around.
  viewportFit: 'cover',
};

/**
 * Reading the nonce (set per request by proxy.ts, see helpers/csp.ts) makes
 * every page render per request: a prerendered page could not carry a fresh
 * nonce. The pages are thin client shells, so the cost is small.
 */
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;

  return (
    <Html lang="pt-br" suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        {/* Sets the theme class before first paint (no white flash in dark
            mode). Static string, nothing user-controlled: see helpers/theme.
            Browsers hide the nonce from the DOM after load, hence the
            hydration warning suppression. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
      </head>
      <Body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        {/* No Suspense here on purpose: AuthProvider no longer reads
            useSearchParams, so pages render with their real content
            instead of a full-screen spinner. */}
        <AuthProvider>{children}</AuthProvider>
        <ServiceWorkerRegister />
        <ErrorReporter />
        {/* limit: marking ten rows quickly would otherwise stack ten "Desfazer"
            toasts; older ones queue and the newest action stays on top. */}
        <ToastContainer
          position="top-right"
          autoClose={4000}
          theme="colored"
          newestOnTop
          limit={3}
        />
      </Body>
    </Html>
  );
}
