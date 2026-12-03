/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: 'http',  hostname: 'localhost' },
      { protocol: 'https', hostname: 'articvms.ddnsgeek.com' },
      { protocol: 'https', hostname: '*.up.railway.app' },
      { protocol: 'https', hostname: '*.supabase.co' },
    ],
  },
  env: {
    NEXT_PUBLIC_APP_NAME: 'ARTIC Vehicle Monitoring System',
    NEXT_PUBLIC_APP_SHORT_NAME: 'ARTIC VMS',
  },
  // Prevent Node.js built-ins from causing SSR errors with browser-only libs (jspdf, xlsx)
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        buffer: 'buffer',
        stream: false,
        crypto: false,
        fs:     false,
        path:   false,
      };
    }
    return config;
  },
};
export default nextConfig;
