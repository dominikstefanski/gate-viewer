import type { NextConfig } from "next";

const config: NextConfig = {
  // Standalone output keeps the Docker image to the traced server files.
  output: "standalone",
  // Run files are posted as raw JSON bodies; the ingest route enforces its own size cap.
  poweredByHeader: false,
  typedRoutes: false,
};

export default config;
