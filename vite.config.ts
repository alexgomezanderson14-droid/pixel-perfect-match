// La configuración de Lovable ya incorpora los plugins de TanStack, React,
// Tailwind y Nitro para Cloudflare. No volver a declararlos manualmente:
// hacerlo genera plugins y bindings duplicados.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
  tanstackStart: {
    server: { entry: "server" },
  },
  // D1 se declara únicamente en wrangler.jsonc para evitar bindings duplicados.
});
