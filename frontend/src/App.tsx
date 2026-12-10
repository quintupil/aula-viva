import { createBrowserRouter, RouterProvider } from 'react-router'
import { GuestRoute, ProtectedRoute } from './auth/ProtectedRoute'
import { Layout } from './components/Layout'
import { NotFound } from './components/ui'
import { CatalogGate } from './content/CatalogGate'
import { LoginPage, RegisterPage } from './pages/AuthPages'
import {
  CoursePage,
  HomePage,
  LegacyCourseRedirect,
  ModulePage,
  NotePage,
  PlatformPage,
  SectionPage,
} from './pages/CoursePages'
import { RoadmapPage } from './pages/RoadmapPage'
import { AccountPage } from './pages/studio/AccountPage'
import { MaterialFormPage } from './pages/studio/MaterialFormPage'
import { NewNotebookPage, NotebookPage } from './pages/studio/NotebookPage'
import { TemplatesPage } from './pages/studio/TemplatesPage'
import { QueuePage } from './pages/studio/QueuePage'
import { ReviewPage } from './pages/studio/ReviewPage'
import { StructurePage } from './pages/studio/StructurePage'

const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <GuestRoute>
        <LoginPage />
      </GuestRoute>
    ),
  },
  {
    path: '/register',
    element: (
      <GuestRoute>
        <RegisterPage />
      </GuestRoute>
    ),
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <CatalogGate>
          <Layout />
        </CatalogGate>
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <HomePage /> },
      // Cuadernos (temas): agrupan materiales de cualquier plantilla. «nuevo» tiene prioridad.
      { path: 'cuadernos/nuevo', element: <NewNotebookPage /> },
      { path: 'cuadernos/:cuadernoId', element: <NotebookPage /> },
      { path: 'cuadernos/:cuadernoId/nuevo', element: <MaterialFormPage /> },
      { path: 'plantillas', element: <TemplatesPage /> },
      // Materiales: /cursos/<plantilla>/<código>/... (p. ej. /cursos/udemy/UD-002-x/notas/comandos)
      { path: 'cursos/:plataformaId', element: <PlatformPage /> },
      // Segmento fijo: tiene prioridad sobre :cursoId (ningún ID de curso se llama "roadmap").
      { path: 'cursos/:plataformaId/roadmap', element: <RoadmapPage /> },
      { path: 'cursos/:plataformaId/nuevo', element: <MaterialFormPage /> },
      { path: 'cursos/:plataformaId/:cursoId', element: <CoursePage /> },
      { path: 'cursos/:plataformaId/:cursoId/editar', element: <MaterialFormPage /> },
      { path: 'cursos/:plataformaId/:cursoId/estructura', element: <StructurePage /> },
      { path: 'cursos/:plataformaId/:cursoId/secciones/:secId', element: <SectionPage /> },
      { path: 'cursos/:plataformaId/:cursoId/modulos/:modId', element: <ModulePage /> },
      { path: 'cursos/:plataformaId/:cursoId/notas/:notaId', element: <NotePage /> },
      { path: 'cola', element: <QueuePage /> },
      { path: 'revision', element: <ReviewPage /> },
      { path: 'cuenta', element: <AccountPage /> },
      // Compatibilidad con las URLs anteriores, sin plataforma.
      { path: 'cursos/:cursoId/*', element: <LegacyCourseRedirect /> },
      { path: '*', element: <NotFound what="Página" /> },
    ],
  },
])

export default function App() {
  return <RouterProvider router={router} />
}
