/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
  // Tell Next.js the project root is THIS directory, not the home folder
  // (prevents it from watching /home/gollaka because of a lockfile up there)
  outputFileTracingRoot: __dirname,
  webpack: (config, { dev }) => {
    if (dev) {
      config.watchOptions = {
        ignored: /node_modules|\.git/,
        poll: false,
        aggregateTimeout: 300,
      };
    }
    return config;
  },
};

module.exports = nextConfig;
