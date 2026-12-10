import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiUrl = process.env.API_URL ?? 'http://localhost:3000'

// El contenido de los cursos ya no se lee de los .md al compilar: viene de la API
// (GET /api/catalog). Para cargar los .md en la base: scripts/migrar-contenido.ts.
// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Mismo origen para la cookie de sesión: /api va al api-gateway.
    proxy: {
      '/api': apiUrl,
    },
  },
})
