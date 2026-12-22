import type { MetadataRoute } from 'next';

/**
 * Makes the app installable ("Adicionar à tela inicial"): opens full screen
 * from its own icon, straight into the dashboard.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: "Controle de ITR's",
    short_name: 'ITR',
    description: 'Gestão de entregas de declarações do Imposto Territorial Rural.',
    lang: 'pt-BR',
    start_url: '/home',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#f8fafc',
    theme_color: '#ffffff',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    // Long-press on the home-screen icon (Android) jumps straight to these.
    shortcuts: [
      { name: 'Pendentes', url: '/home?status=pendentes' },
      { name: 'Histórico', url: '/history' },
    ],
  };
}
