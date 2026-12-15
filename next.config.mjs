/** @type {import('next').NextConfig} */
// PAGES_BASE_PATH is set only by scripts/build-pages.mjs, for the static GitHub Pages demo.
const pages = process.env.PAGES_BASE_PATH;
export default {
  images: { unoptimized: true },
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  ...(pages ? { output: "export", basePath: pages, trailingSlash: true } : {}),
};
