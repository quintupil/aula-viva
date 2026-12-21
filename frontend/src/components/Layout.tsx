import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useMatch, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import {
  type Course,
  coursePath,
  findCourse,
  findNotebook,
  findTemplate,
  notebookPath,
  notebooks,
  notebooksByCategory,
  roadmap,
  ROADMAP_PATH,
  useCatalogVersion,
} from '../content'
import { PERSONAL, type PersonalKind } from '../studio/personal'
import { SidebarToggle } from './SidebarToggle'

const linkClass = (active: boolean, size = 'text-sm') =>
  `block truncate rounded-md px-3 py-1.5 ${size} ${
    active
      ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
  }`

const Count = ({ n }: { n: number }) => (
  <span className="rounded-full bg-slate-200 px-2 text-xs font-normal text-slate-600 dark:bg-slate-700 dark:text-slate-300">
    {n}
  </span>
)

/** Submenú «Notas» o «Laboratorios» de un curso, si tiene. */
function CourseDocs({ course, kind, active }: { course: Course; kind: PersonalKind; active: boolean }) {
  const { icon, title, segment, of } = PERSONAL[kind]
  const docs = of(course)
  if (docs.length === 0) return null
  return (
    <details open={active || undefined} className="group/notas ml-3">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">
        <span>
          {icon} {title}
        </span>
        <span aria-hidden className="text-slate-400 transition-transform group-open/notas:rotate-90">
          ›
        </span>
      </summary>
      <ul className="mt-0.5 ml-2 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
        {docs.map((doc) => (
          <li key={doc.slug}>
            <NavLink
              to={`${coursePath(course)}/${segment}/${doc.slug}`}
              className={({ isActive }) => linkClass(isActive, 'text-xs')}
              title={doc.title}
            >
              {doc.title}
            </NavLink>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Curso del menú: enlace a su ficha y los submenús de sus notas y laboratorios. */
function CourseItem({ course }: { course: Course }) {
  const { cursoId, notaId, labId } = useParams()
  const isActive = course.id === cursoId

  return (
    <li>
      <NavLink to={`${coursePath(course)}`} end className={() => linkClass(isActive && !notaId && !labId)} title={course.title}>
        {findTemplate(course.platformSlug)?.icon ?? '•'} {course.title}
      </NavLink>
      <CourseDocs course={course} kind="note" active={isActive && !!notaId} />
      <CourseDocs course={course} kind="lab" active={isActive && !!labId} />
    </li>
  )
}

function Sidebar() {
  // Se repinta cuando el catálogo se recarga (p. ej. la cantidad de cursos del roadmap).
  useCatalogVersion()
  const { cursoId, cuadernoId } = useParams()
  const activeCourse = findCourse(cursoId)
  const active = activeCourse ? notebooks.find((n) => n.id === activeCourse.notebookId) : findNotebook(cuadernoId)
  const activeNotebook = active?.id
  const activeCategory = active ? (active.categorySlug ?? '') : undefined
  const groups = notebooksByCategory()

  return (
    <nav aria-label="Cuadernos por categoría" className="space-y-1 p-4">
      <NavLink
        to="/"
        end
        className={({ isActive }) =>
          `block rounded-lg px-3 py-2 text-sm font-medium ${
            isActive
              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
          }`
        }
      >
        Inicio
      </NavLink>
      <NavLink to="/tareas" className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        📋 Tareas
      </NavLink>
      <NavLink to="/cola" className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        ⏳ Cola de trabajos
      </NavLink>
      <NavLink to="/revision" className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        ✅ Revisión
      </NavLink>
      <NavLink to={ROADMAP_PATH} className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        <span className="flex items-center justify-between">
          <span>🗺️ Roadmap</span>
          <Count n={roadmap.length} />
        </span>
      </NavLink>
      <NavLink to="/plantillas" className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        🧩 Plantillas
      </NavLink>
      <p className="px-3 pt-4 pb-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">Cuadernos</p>
      {groups.length === 0 && <p className="px-3 py-1.5 text-xs text-slate-400">Sin cuadernos todavía</p>}
      {groups.map((category) => (
        <details key={category.slug} open={category.slug === activeCategory || groups.length === 1 || undefined} className="group/cat">
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">
            <span>{category.name}</span>
            <span className="flex items-center gap-2">
              <Count n={category.notebooks.length} />
              <span aria-hidden className="text-slate-400 transition-transform group-open/cat:rotate-90">
                ›
              </span>
            </span>
          </summary>
          <ul className="mt-1 ml-3 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
            {category.notebooks.map((notebook) => (
              <li key={notebook.id}>
                <NavLink
                  to={notebookPath(notebook)}
                  className={() => linkClass(notebook.id === activeNotebook && !cursoId, 'text-sm font-medium')}
                  title={notebook.title}
                >
                  📓 {notebook.title}
                </NavLink>
                {notebook.materials.length > 0 && (
                  <ul className="ml-3 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
                    {notebook.materials.map((course) => (
                      <CourseItem key={course.id} course={course} />
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </nav>
  )
}

export function Layout() {
  const { user, logout } = useAuth()
  // El tablero de tareas tiene cuatro columnas: usa todo el ancho.
  const wide = useMatch('/tareas') !== null
  // menuOpen: menú deslizante en móvil. desktopOpen: menú fijo en pantallas grandes (se recuerda entre visitas).
  const [menuOpen, setMenuOpen] = useState(false)
  const [desktopOpen, setDesktopOpen] = useState(() => localStorage.getItem('sidebar-desktop-open') !== 'false')

  useEffect(() => {
    localStorage.setItem('sidebar-desktop-open', String(desktopOpen))
  }, [desktopOpen])

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="rounded-md p-2 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Abrir menú"
            aria-expanded={menuOpen}
            aria-controls="menu-cursos"
          >
            <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden>
              <path d="M3 5h14v2H3zm0 4h14v2H3zm0 4h14v2H3z" />
            </svg>
          </button>
          <Link to="/" className="font-semibold tracking-tight">
            📚 Mis cuadernos
          </Link>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <Link to="/cuenta" title="Mi cuenta" className="hidden text-slate-600 hover:text-indigo-600 hover:underline sm:inline dark:text-slate-300 dark:hover:text-indigo-400">
            {user?.name}
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-lg border border-slate-300 px-3 py-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            Salir
          </button>
        </div>
      </header>

      <div className="flex">
        {menuOpen && (
          <div className="fixed inset-0 z-10 bg-black/30 lg:hidden" onClick={() => setMenuOpen(false)} aria-hidden />
        )}
        <aside
          id="menu-cursos"
          // Cierra el menú móvil al elegir un enlace.
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a')) setMenuOpen(false)
          }}
          className={`fixed inset-y-0 top-14 z-20 w-72 shrink-0 overflow-y-auto border-r border-slate-200 bg-white transition-transform lg:h-[calc(100vh-3.5rem)] dark:border-slate-800 dark:bg-slate-900 ${
            menuOpen ? 'translate-x-0' : '-translate-x-full'
          } ${desktopOpen ? 'lg:sticky lg:translate-x-0' : 'lg:hidden'}`}
        >
          <Sidebar />
        </aside>
        <SidebarToggle open={desktopOpen} onToggle={() => setDesktopOpen((open) => !open)} />
        <main className="min-w-0 flex-1 px-4 py-8 sm:px-8">
          <div className={`mx-auto ${wide ? 'max-w-screen-2xl' : desktopOpen ? 'max-w-4xl' : 'max-w-6xl'}`}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
