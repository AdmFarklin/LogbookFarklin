import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { THEMES, getSavedTheme, saveTheme, getSavedMode, saveMode } from '../lib/theme'

const svgProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
}

const ICONS = {
  dashboard: (
    <svg {...svgProps}>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.8" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8" />
    </svg>
  ),
  clipboard: (
    <svg {...svgProps}>
      <rect x="5" y="4" width="14" height="17" rx="2.5" />
      <path d="M9 4V3h6v1" />
      <path d="M7.5 14h2.2l1.5-3.5 2 6 1.3-2.5h2" />
    </svg>
  ),
  layers: (
    <svg {...svgProps}>
      <path d="M12 3 3 8l9 5 9-5-9-5Z" />
      <path d="m3 12.5 9 5 9-5" />
      <path d="m3 17 9 5 9-5" />
    </svg>
  ),
  share: (
    <svg {...svgProps}>
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6" />
    </svg>
  ),
  calendar: (
    <svg {...svgProps}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  ),
  chart: (
    <svg {...svgProps}>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  ),
  pill: (
    <svg {...svgProps}>
      <rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)" />
      <path d="m8.5 8.5 7 7" />
    </svg>
  ),
  info: (
    <svg {...svgProps}>
      <path d="M21 12a8.5 8.5 0 0 1-12.4 7.5L3 21l1.6-5.3A8.5 8.5 0 1 1 21 12Z" />
      <path d="M12 11v4.5" />
      <path d="M12 8h.01" />
    </svg>
  ),
  gear: (
    <svg {...svgProps}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </svg>
  ),
  cross: (
    <svg {...svgProps} strokeWidth={2.4}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  logout: (
    <svg {...svgProps}>
      <path d="M12 3v8" />
      <path d="M17.7 6.3a8 8 0 1 1-11.4 0" />
    </svg>
  ),
  menu: (
    <svg {...svgProps}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  ),
}

function NavItem({ to, end, icon, label, badge, onClick }) {
  return (
    <NavLink to={to} end={end} onClick={onClick} className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
      {icon}
      <span>{label}</span>
      {badge != null && <span className="nav-badge">{badge}</span>}
    </NavLink>
  )
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2)
  if (parts.length === 0) return '?'
  return parts.map((p) => p[0]).join('').toUpperCase()
}

function ThemePicker() {
  const [current, setCurrent] = useState(getSavedTheme())
  const [mode, setMode] = useState(getSavedMode())
  return (
    <div className="theme-picker">
      <button
        type="button"
        className="mode-toggle"
        aria-pressed={mode === 'dark'}
        onClick={() => setMode(saveMode(mode === 'dark' ? 'light' : 'dark'))}
      >
        <span aria-hidden="true">{mode === 'dark' ? '☀' : '☾'}</span>
        {mode === 'dark' ? 'Mode terang' : 'Mode gelap'}
      </button>
      <div className="nav-section-title">Warna aplikasi</div>
      <div className="theme-swatches" role="radiogroup" aria-label="Pilih warna aplikasi">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={current === t.id}
            aria-label={t.label}
            title={t.label}
            className={`theme-swatch${current === t.id ? ' selected' : ''}`}
            style={{ background: t.vars.accent }}
            onClick={() => setCurrent(saveTheme(t.id))}
          />
        ))}
      </div>
    </div>
  )
}

export default function Nav() {
  const { profile, isAdmin, signOut } = useAuth()
  const [open, setOpen] = useState(false)

  function closeMenu() {
    setOpen(false)
  }

  return (
    <>
      <button
        type="button"
        className={`nav-toggle${open ? ' is-open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Tutup menu' : 'Buka menu'}
        aria-expanded={open}
      >
        {ICONS.menu}
      </button>

      <div className={`nav-overlay${open ? ' open' : ''}`} onClick={closeMenu} aria-hidden="true" />

      <nav className={`app-sidebar${open ? ' open' : ''}`} aria-label="Navigasi utama">
        <div className="sidebar-brand">
          <span className="brand-logo">{ICONS.cross}</span>
          <span className="brand-text">
            <strong>Logbook Apoteker</strong>
            <span>Instalasi Farmasi</span>
          </span>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">Utama</div>
          <NavItem to="/" end icon={ICONS.dashboard} label="Dashboard" onClick={closeMenu} />
          <NavItem to="/assessments" end icon={ICONS.clipboard} label="Asesmen Pasien" onClick={closeMenu} />
          <NavItem to="/assessments/ruangan" icon={ICONS.layers} label="Input per Ruangan" onClick={closeMenu} />
          <NavItem to="/assessments/all" icon={ICONS.layers} label="Semua Asesmen" onClick={closeMenu} />
          <NavItem to="/jadwal" icon={ICONS.calendar} label="Jadwal Asesmen" onClick={closeMenu} />
          <NavItem to="/pembagian" icon={ICONS.share} label="Pembagian" onClick={closeMenu} />
          <NavItem to="/rekap" icon={ICONS.chart} label="Rekapitulasi" onClick={closeMenu} />
        </div>

        <div className="nav-section">
          <div className="nav-section-title">Klinis</div>
          <NavItem to="/antibiotics" icon={ICONS.pill} label="Monitoring Antibiotik" onClick={closeMenu} />
          <NavItem to="/pio" icon={ICONS.info} label="PIO" onClick={closeMenu} />
        </div>

        {isAdmin && (
          <div className="nav-section">
            <div className="nav-section-title">Sistem</div>
            <NavItem to="/admin" icon={ICONS.gear} label="Admin" onClick={closeMenu} />
          </div>
        )}

        <ThemePicker />

        <div className="sidebar-user">
          <span className="user-avatar">{initials(profile?.full_name)}</span>
          <span className="user-meta">
            <strong>{profile?.full_name ?? '…'}</strong>
            <span>{isAdmin ? 'Administrator' : 'Apoteker Klinis'}</span>
          </span>
          <button type="button" className="logout-btn" onClick={signOut} aria-label="Keluar" title="Keluar">
            {ICONS.logout}
          </button>
        </div>
      </nav>

      <nav className="bottom-nav" aria-label="Navigasi cepat">
        <NavLink to="/" end className="bottom-nav-item">
          {ICONS.dashboard}
          <span>Beranda</span>
        </NavLink>
        <NavLink to="/assessments" end className="bottom-nav-item">
          {ICONS.clipboard}
          <span>Asesmen</span>
        </NavLink>
        <NavLink to="/jadwal" className="bottom-nav-item">
          {ICONS.calendar}
          <span>Jadwal</span>
        </NavLink>
        <NavLink to="/pembagian" className="bottom-nav-item">
          {ICONS.share}
          <span>Pembagian</span>
        </NavLink>
        <button type="button" className="bottom-nav-item bottom-nav-more" onClick={() => setOpen(true)} aria-label="Menu lainnya">
          {ICONS.menu}
          <span>Menu</span>
        </button>
      </nav>
    </>
  )
}
