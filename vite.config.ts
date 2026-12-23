import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // `npm run dev` runs the API with wrangler on port 8787 next to this server.
  server: { proxy: { '/api': 'http://localhost:8787' } },
})
