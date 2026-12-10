import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { type Course, coursePath, findCourse, platforms, roadmapPath, useCatalogVersion } from '../content'
import { SidebarToggle } from './SidebarToggle'

const linkClass = (active: boolean, size = 'text-sm') =>
  `block truncate rounded-md px-3 py-1.5 ${size} ${
    active
      ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
  }`

const Chevron = () => (
  <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-90">
    ›
  </span>
)

const Count = ({ n }: { n: number }) => (
  <span className="rounded-full bg-slate-200 px-2 text-xs font-normal text-slate-600 dark:bg-slate-700 dark:text-slate-300">
    {n}
  </span>
)

/** Curso del menú: enlace a su ficha y, si tiene archivos en notas/, un submenú «Notas». */
function CourseItem({ course }: { course: Course }) {
  const { cursoId, notaId } = useParams()
  const isActive = course.id === cursoId

  return (
    <li>
      <NavLink to={`${coursePath(course)}`} end className={() => linkClass(isActive && !notaId)} title={course.title}>
        {course.title}
      </NavLink>
      {course.notes.length > 0 && (
        <details open={(isActive && !!notaId) || undefined} className="group/notas ml-3">
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-3 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800">
            <span>📝 Notas</span>
            <span aria-hidden className="text-slate-400 transition-transform group-open/notas:rotate-90">
              ›
            </span>
          </summary>
          <ul className="mt-0.5 ml-2 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
            {course.notes.map((note) => (
              <li key={note.slug}>
                <NavLink
                  to={`${coursePath(course)}/notas/${note.slug}`}
                  className={({ isActive: active }) => linkClass(active, 'text-xs')}
                  title={note.title}
                >
                  {note.title}
                </NavLink>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

function Sidebar() {
  // Se repinta cuando el catálogo se recarga (p. ej. la cantidad de cursos del roadmap).
  useCatalogVersion()
  const { cursoId, plataformaId } = useParams()
  const activeCourse = findCourse(cursoId)
  const activePlatform = activeCourse?.platformSlug ?? plataformaId
  const activeCategory = activeCourse && `${activeCourse.platformSlug}/${activeCourse.categorySlug}`

  return (
    <nav aria-label="Cuadernos por plataforma y categoría" className="space-y-1 p-4">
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
      <NavLink to="/cola" className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        ⏳ Cola de trabajos
      </NavLink>
      <NavLink to="/revision" className={({ isActive }) => linkClass(isActive, 'text-sm font-medium')}>
        ✅ Revisión
      </NavLink>
      {platforms.map((platform) => (
        <details
          key={platform.slug}
          // Con una sola plataforma se muestra abierta; con varias, solo la activa.
          open={platforms.length === 1 || platform.slug === activePlatform || undefined}
          className="group"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800">
            <span>{platform.name}</span>
            <span className="flex items-center gap-2">
              <Count n={platform.categories.reduce((n, c) => n + c.courses.length, 0)} />
              <Chevron />
            </span>
          </summary>
          <div className="mt-1 ml-3 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
            <NavLink
              to={roadmapPath(platform.slug)}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-lg px-3 py-1.5 text-sm font-semibold ${
                  isActive
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                    : 'text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`
              }
            >
              <span>🗺️ Roadmap</span>
              <Count n={platform.roadmap.length} />
            </NavLink>
            {platform.categories.map((category) => (
              <details
                key={category.slug}
                open={`${platform.slug}/${category.slug}` === activeCategory || undefined}
                className="group/cat"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">
                  <span>{category.name}</span>
                  <span className="flex items-center gap-2">
                    <Count n={category.courses.length} />
                    <span aria-hidden className="text-slate-400 transition-transform group-open/cat:rotate-90">
                      ›
                    </span>
                  </span>
                </summary>
                <ul className="mt-1 ml-3 space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-700">
                  {category.courses.length === 0 && (
                    <li className="px-3 py-1.5 text-xs text-slate-400">Sin cuadernos todavía</li>
                  )}
                  {category.courses.map((course) => (
                    <CourseItem key={course.id} course={course} />
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </details>
      ))}
    </nav>
  )
}

export function Layout() {
  const { user, logout } = useAuth()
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
          <div className={`mx-auto ${desktopOpen ? 'max-w-4xl' : 'max-w-6xl'}`}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
