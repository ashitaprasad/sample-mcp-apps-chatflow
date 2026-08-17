import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// One MCP App (one HTML entry) is built per invocation, so that
// vite-plugin-singlefile can inline everything into a single file.
const INPUT = process.env.INPUT;
if (!INPUT) {
  throw new Error("INPUT environment variable is not set");
}

const isDevelopment = process.env.NODE_ENV === "development";

export default defineConfig({
  plugins: [viteSingleFile()],
  build: {
    sourcemap: isDevelopment ? "inline" : undefined,
    cssMinify: !isDevelopment,
    minify: !isDevelopment,

    rollupOptions: {
      input: INPUT,
    },
    outDir: "dist",
    // The server build and the other apps also write here.
    emptyOutDir: false,
  },
});
