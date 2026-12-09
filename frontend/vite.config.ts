import fs from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { roadmapPlugin } from './scripts/roadmap-plugin.ts'

// Raíz de las notas (01-udemy-v1): de ahí se leen los .md de los cursos.
const notesRoot = path.resolve(import.meta.dirname, '../..')
const apiUrl = process.env.API_URL ?? 'http://localhost:3000'

// Vite solo vigila su propia raíz (frontend/). Sin esto, los .md nuevos de las notas
// (secciones, capítulos, notas) no entran en import.meta.glob hasta reiniciar `npm run dev`.
// Se vigilan las carpetas de categoría (NN-*) y _roadmap.md, no toda la raíz, para no
// recorrer app-doc-curso/ ni sus node_modules. Una categoría nueva requiere reiniciar.
function watchNotesPlugin(root: string): Plugin {
  return {
    name: 'watch-notes',
    apply: 'serve',
    configureServer(server) {
      const categories = fs
        .readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^\d\d-/.test(d.name))
        .map((d) => path.join(root, d.name))
      server.watcher.add([...categories, path.join(root, '_roadmap.md')])
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // roadmapPlugin: en `npm run dev`, la app puede agregar cursos a _roadmap.md (POST /__notas/roadmap).
  // watchNotesPlugin: en `npm run dev`, los .md nuevos de las notas aparecen sin reiniciar.
  plugins: [react(), tailwindcss(), roadmapPlugin({ notesRoot, apiUrl }), watchNotesPlugin(notesRoot)],
  server: {
    // Permite que import.meta.glob lea archivos fuera de la carpeta del frontend.
    fs: { allow: [notesRoot] },
    // Mismo origen para la cookie de sesión: /api va al api-gateway.
    proxy: {
      '/api': apiUrl,
    },
  },
})
