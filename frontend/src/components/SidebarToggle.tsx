type SidebarToggleProps = {
  open: boolean
  onToggle: () => void
}

/**
 * Botón redondo sobre el borde derecho del menú lateral (solo en pantallas grandes).
 * Con el menú abierto queda centrado sobre el borde y su flecha apunta a la izquierda (cerrar);
 * con el menú cerrado queda pegado al borde izquierdo de la pantalla y la flecha apunta a la derecha (abrir).
 * Se renderiza como una columna de ancho 0 entre el <aside> y el <main>.
 */
export function SidebarToggle({ open, onToggle }: SidebarToggleProps) {
  const label = open ? 'Ocultar menú' : 'Mostrar menú'

  return (
    <div className="relative hidden w-0 shrink-0 lg:block">
      <div className="sticky top-[50vh] z-20">
        <button
          type="button"
          onClick={onToggle}
          aria-label={label}
          title={label}
          aria-controls="menu-cursos"
          aria-expanded={open}
          className={`flex size-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-md transition hover:border-indigo-300 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-indigo-700 dark:hover:text-indigo-300 ${
            open ? '-translate-x-1/2' : 'translate-x-2'
          }`}
        >
          <svg viewBox="0 0 20 20" className={`size-5 transition-transform ${open ? '' : 'rotate-180'}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path d="M12.5 5l-5 5 5 5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  )
}
