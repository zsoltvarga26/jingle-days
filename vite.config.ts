import netlify from '@netlify/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  // A Netlify plugin a fejlesztői szerverben is futtatja az /api függvényeket és a Blobs tárolót.
  // Edge függvény nincs a projektben; az emulációja a gépen lévő Deno-tól függ, ezért ki van kapcsolva.
  plugins: [react(), netlify({ edgeFunctions: { enabled: false } })],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // A palettateszt a tokens.css nyers szövegét olvassa (?raw), ehhez a CSS-feldolgozás kell.
    css: true,
  },
})
