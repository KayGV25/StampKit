/** @type {import('next').NextConfig} */
const nextConfig = {
  // sharp ships native binaries; keep it out of the server bundle.
  serverExternalPackages: ["sharp"],
};

export default nextConfig;
