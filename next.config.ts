import type { NextConfig } from 'next';

// Hôtes autorisés à appeler l'application en développement (ex. Codespaces, tunnel, IP du réseau local).
// Variable : NEXT_ALLOWED_ORIGINS="mon-site.app.github.dev,192.168.1.20:3000" (séparés par des virgules).
// Sans cela, Next.js refuse les Server Actions (« Invalid Server Actions request ») dès que l'en-tête
// Origin du navigateur ne correspond pas à l'hôte vu par le serveur (proxy, tunnel, autre adresse).
const extraOrigins = (process.env.NEXT_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const isProd = process.env.NODE_ENV === 'production';

// Politique de sécurité du contenu (production uniquement : le mode développement a besoin d'eval et de WebSocket locaux).
// Lecteurs intégrés limités à Twitch et YouTube (nocookie) ; flux HLS et logos externes en https ; connexions temps réel Supabase.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss://*.supabase.co",
  "media-src 'self' blob: https:",
  'frame-src https://player.twitch.tv https://clips.twitch.tv https://www.youtube-nocookie.com',
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  ...(isProd
    ? [
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
        { key: 'Content-Security-Policy', value: csp },
      ]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: extraOrigins.map((origin) => origin.replace(/:\d+$/, '')),
  experimental: {
    serverActions: {
      allowedOrigins: ['localhost:3000', '127.0.0.1:3000', ...extraOrigins],
    },
  },
  images: {
    // Avatars, bannières et logos servis par Supabase Storage (buckets publics)
    remotePatterns: [{ protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' }],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
