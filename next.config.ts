import type { NextConfig } from "next";

const config: NextConfig = {
  // The Docker build sets this: standalone output keeps the image to the traced server
  // files. Locally `next start` is used, which does not support standalone output.
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  poweredByHeader: false,
};

export default config;
