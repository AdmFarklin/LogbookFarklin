import { NavLink } from 'react-router-dom'

/* Ikon garis sederhana (24x24) — dipakai di kartu statistik */
const svgProps = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

export const Icons = {
  patients: (
    <svg {...svgProps}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5" />
      <path d="M16.5 5.2a3 3 0 0 1 0 5.6M18 14c1.8.6 3 2.2 3 4.5" />
    </svg>
  ),
  alert: (
    <svg {...svgProps}>
      <path d="M12 3.5 2.8 19.5h18.4L12 3.5z" />
      <path d="M12 10v4.2M12 17.2h.01" />
    </svg>
  ),
  report: (
    <svg {...svgProps}>
      <path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10A.5.5 0 0 1 7 20V3.5z" />
      <path d="m9.5 14 2 2 3.5-4" />
    </svg>
  ),
  pill: (
    <svg {...svgProps}>
      <rect x="2.8" y="8.2" width="18.4" height="7.6" rx="3.8" transform="rotate(-35 12 12)" />
      <path d="m9.2 9.2 5.6 5.6" />
    </svg>
  ),
  search: (
    <svg {...svgProps} width={18} height={18}>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.2-4.2" />
    </svg>
  ),
  check: (
    <svg {...svgProps}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.3 2.8 2.8L16.2 9.5" />
    </svg>
  ),
  calendar: (
    <svg {...svgProps} width={16} height={16}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  ),
  refresh: (
    <svg {...svgProps} width={17} height={17}>
      <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4.5h-4.5" />
    </svg>
  ),
}

/**
 * Banner judul halaman bergaya farmasi klinis.
 * tabs: [{ to, label, end? }]  -> tab pil (pindah halaman)
 * icon: (opsional) node ikon di kotak kiri judul; default ikon kapsul
 * action: node tambahan di sisi kanan baris tab (mis. tombol tambah)
 * breadcrumb: (opsional) array string, mis. ['Beranda', 'Asesmen']; item terakhir = halaman aktif
 */
export default function PageHero({
  title,
  subtitle,
  badge = 'Farmasi Klinis · Instalasi Farmasi',
  tabs,
  action,
  wide,
  breadcrumb = null,
  icon = Icons.pill,
}) {
  const today = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  return (
    <header className={`hero ${wide ? 'hero--wide' : ''}`}>
      <div className="hero-inner">
        <div className="hero-main">
          <span className="hero-mark" aria-hidden="true">
            {icon}
          </span>
          <div className="hero-text">
            {Array.isArray(breadcrumb) && breadcrumb.length > 0 && (
              <nav className="hero-breadcrumb" aria-label="Breadcrumb">
                <ol>
                  {breadcrumb.map((item, i) => (
                    <li key={`${i}-${item}`} aria-current={i === breadcrumb.length - 1 ? 'page' : undefined}>
                      {item}
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="hero-side">
            <span className="hero-badge">{badge}</span>
            <span className="hero-date">
              {Icons.calendar}
              {today}
            </span>
          </div>
        </div>

        {(tabs || action) && (
          <div className="hero-tabs-row">
            {tabs && (
              <nav className="hero-tabs">
                {tabs.map((t) => (
                  <NavLink key={t.to} to={t.to} end={t.end} className="hero-tab">
                    {t.label}
                  </NavLink>
                ))}
              </nav>
            )}
            {action && <div className="hero-action">{action}</div>}
          </div>
        )}
      </div>
    </header>
  )
}

/**
 * trend (opsional): { dir: 'up' | 'down', value: number, label?: string }
 * -> menampilkan penanda kecil ▲/▼ di samping angka.
 */
export function StatCard({ icon, tone = 'teal', value, label, trend }) {
  const hasTrend = !!trend && (trend.dir === 'up' || trend.dir === 'down')
  const trendText = hasTrend
    ? `${trend.dir === 'up' ? 'naik' : 'turun'} ${trend.value}${trend.label ? ` ${trend.label}` : ''}`
    : ''
  return (
    <div className="stat2">
      <span className={`stat2-icon stat2-icon--${tone}`}>{icon}</span>
      <div className="stat2-text">
        {hasTrend ? (
          <div className="stat2-value">
            <strong>{value}</strong>
            <span className={`stat2-trend stat2-trend--${trend.dir}`} title={trendText}>
              <span aria-hidden="true">
                {trend.dir === 'up' ? '▲' : '▼'} {trend.value}
              </span>
              <span className="sr-only">{trendText}</span>
            </span>
          </div>
        ) : (
          <strong>{value}</strong>
        )}
        <span>{label}</span>
      </div>
    </div>
  )
}
