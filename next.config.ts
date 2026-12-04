import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A separate build folder can be chosen for one-off verification builds,
  // so they never touch the running dev server's .next folder.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    // Vehicle Excel uploads go through a Server Action.
    serverActions: { bodySizeLimit: "8mb" },
  },
  serverExternalPackages: ["exceljs", "postgres", "nodemailer"],
};

export default nextConfig;
