import { niceAxis } from '../lib/rekap'

// Warna tetap yang sama di semua grafik (mengikuti tema aplikasi bila memakai --accent)
export const LEVEL_COLORS = { l1: 'var(--level-1, #3f7a4c)', l2: 'var(--level-2, #0f6f68)', l3: 'var(--level-3, #a23b1f)' }
export const LEVEL_LABELS = { l1: 'Level 1', l2: 'Level 2', l3: 'Level 3 (intensive care)' }
export const STATUS_COLORS = {
  baru: 'var(--accent, #0d9488)',
  ulang: 'var(--violet, #6b4fc8)',
  pulang: '#94a3b8',
  konfirmasi: 'var(--accent-warn, #8a5a00)',
}
export const STATUS_LABELS = { baru: 'Asesmen baru', ulang: 'Asesmen ulang', pulang: 'Pulang', konfirmasi: 'Konfirmasi resep' }

export function Legend({ items }) {
  return (
    <ul className="rk-legend">
      {items.map((it) => (
        <li key={it.label}>
          <span className="rk-dot" style={{ background: it.color }} />
          {it.label}
          {it.value != null && <strong>{it.value}</strong>}
        </li>
      ))}
    </ul>
  )
}

/** Bar horizontal bertumpuk per baris (mis. per apoteker). rows: [{ id, name, total, segments:[{key,value,color,label}] }] */
export function StackedBars({ rows, meId }) {
  const max = Math.max(1, ...rows.map((r) => r.total))
  return (
    <div className="rk-stack">
      {rows.map((r) => (
        <div key={r.id} className={`rk-stack-row ${r.id === meId ? 'is-me' : ''}`}>
          <span className="rk-stack-name" title={r.fullName || r.name}>
            {r.name}
            {r.id === meId ? ' (saya)' : ''}
          </span>
          <span className="rk-stack-track" role="img" aria-label={`${r.name}: ${r.total} asesmen`}>
            {r.segments.map((s) =>
              s.value > 0 ? (
                <span
                  key={s.key}
                  className="rk-stack-seg"
                  style={{ width: `${(s.value / max) * 100}%`, background: s.color }}
                  title={`${s.label}: ${s.value}`}
                >
                  {(s.value / max) * 100 >= 7 ? s.value : ''}
                </span>
              ) : null
            )}
          </span>
          <strong className="rk-stack-total">{r.total}</strong>
        </div>
      ))}
    </div>
  )
}

/** Donat SVG. segments: [{ label, value, color }] */
export function Donut({ segments, centerValue, centerLabel }) {
  const total = segments.reduce((t, s) => t + s.value, 0)
  const R = 54
  const C = 2 * Math.PI * R
  let acc = 0
  return (
    <div className="rk-donut-wrap">
      <svg viewBox="0 0 140 140" className="rk-donut" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(', ')}>
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--border, #e2e8f0)" strokeWidth="20" />
        {total > 0 &&
          segments.map((s) => {
            if (s.value <= 0) return null
            const len = (s.value / total) * C
            const el = (
              <circle
                key={s.label}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                style={{ stroke: s.color }}
                strokeWidth="20"
                strokeDasharray={`${Math.max(0, len - (segments.filter((x) => x.value > 0).length > 1 ? 1.5 : 0))} ${C}`}
                strokeDashoffset={-acc}
                transform="rotate(-90 70 70)"
              >
                <title>{`${s.label}: ${s.value} (${Math.round((s.value / total) * 100)}%)`}</title>
              </circle>
            )
            acc += len
            return el
          })}
        <text x="70" y="68" textAnchor="middle" className="rk-donut-num">
          {centerValue ?? total}
        </text>
        <text x="70" y="86" textAnchor="middle" className="rk-donut-sub">
          {centerLabel}
        </text>
      </svg>
      <ul className="rk-donut-legend">
        {segments.map((s) => (
          <li key={s.label}>
            <span className="rk-dot" style={{ background: s.color }} />
            <span className="rk-donut-label">{s.label}</span>
            <strong>{s.value}</strong>
            <span className="muted">{total ? `${Math.round((s.value / total) * 100)}%` : '0%'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Kolom bertumpuk per hari (Level 1/2/3). days: [{ day, date, l1, l2, l3, other, total }] */
export function DailyColumns({ days }) {
  const W = 680
  const H = 240
  const pl = 34
  const pr = 8
  const pt = 12
  const pb = 28
  const iw = W - pl - pr
  const ih = H - pt - pb
  const axis = niceAxis(Math.max(0, ...days.map((d) => d.total)))
  const step = iw / days.length
  const bw = step * 0.66
  const y = (v) => pt + ih - (v / axis.top) * ih
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="rk-daily" role="img" aria-label="Jumlah asesmen per hari menurut level">
      {axis.values.map((v) => (
        <g key={v}>
          <line x1={pl} x2={W - pr} y1={y(v)} y2={y(v)} className="rk-grid" />
          <text x={pl - 6} y={y(v) + 3.5} textAnchor="end" className="rk-axis">
            {v}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const x = pl + i * step + (step - bw) / 2
        let base = 0
        const parts = [
          ['l1', d.l1],
          ['l2', d.l2],
          ['l3', d.l3],
          ['other', d.other],
        ]
        const dow = new Date(`${d.date}T00:00:00`).getDay()
        const weekend = dow === 0 || dow === 6
        return (
          <g key={d.date}>
            {weekend && <rect x={pl + i * step} y={pt} width={step} height={ih} className="rk-weekend" />}
            {parts.map(([k, v]) => {
              if (!v) return null
              const h = (v / axis.top) * ih
              const rect = (
                <rect key={k} x={x} y={y(base + v)} width={bw} height={h} rx="1.5" style={{ fill: LEVEL_COLORS[k] || '#94a3b8' }}>
                  <title>{`${d.day} — ${LEVEL_LABELS[k] || 'Lainnya'}: ${v}`}</title>
                </rect>
              )
              base += v
              return rect
            })}
            {d.total === 0 && <rect x={x} y={y(0) - 1.5} width={bw} height="1.5" className="rk-empty-day" />}
            {(d.day === 1 || d.day % 5 === 0 || d.day === days.length) && (
              <text x={x + bw / 2} y={H - 9} textAnchor="middle" className={`rk-axis ${weekend ? 'is-weekend' : ''}`}>
                {d.day}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

/** Bar horizontal sederhana. rows: [{ label, value, color, sub }] */
export function HBars({ rows, unit = '' }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="rk-hbars">
      {rows.map((r) => (
        <div key={r.label} className="rk-hbar">
          <span className="rk-hbar-label" title={r.label}>
            {r.label}
            {r.sub && <small>{r.sub}</small>}
          </span>
          <span className="rk-hbar-track">
            <span className="rk-hbar-fill" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} />
          </span>
          <strong className="rk-hbar-val">
            {r.value}
            {unit}
          </strong>
        </div>
      ))}
    </div>
  )
}

/** Peta panas ruangan (baris) x apoteker (kolom). heat: { wards, pharmacists, cell(w,p), max } */
export function Heatmap({ heat, nameOf }) {
  return (
    <div className="rk-heat-scroll">
      <table className="rk-heat">
        <thead>
          <tr>
            <th scope="col">Ruangan</th>
            {heat.pharmacists.map((p) => (
              <th key={p.id} scope="col" title={p.fullName || p.name}>
                {nameOf(p)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {heat.wards.map((w) => (
            <tr key={w.id}>
              <th scope="row">{w.name}</th>
              {heat.pharmacists.map((p) => {
                const v = heat.cell(w.id, p.id)
                const pct = Math.round((v / heat.max) * 85)
                return (
                  <td
                    key={p.id}
                    className={v === 0 ? 'is-zero' : ''}
                    style={v > 0 ? { background: `color-mix(in srgb, var(--accent, #0d9488) ${Math.max(10, pct)}%, #ffffff)`, color: pct > 55 ? '#ffffff' : 'inherit' } : undefined}
                    title={`${w.name} · ${p.name}: ${v}`}
                  >
                    {v || '·'}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
