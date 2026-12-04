import { useEffect, useId, useMemo, useRef, useState } from 'react'

/**
 * Pilih ruangan dengan cara diketik (pencarian) atau diklik.
 * value    : id ruangan (string/number) atau '' bila kosong
 * onChange : (idString) => void  — '' bila belum ada ruangan yang cocok
 * wards    : [{ id, name, level, is_active? }]
 */
export default function WardCombobox({ wards, value, onChange, placeholder = 'Ketik atau pilih ruangan…', required = true }) {
  const listId = useId()
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const typing = useRef(false)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [filtering, setFiltering] = useState(false)
  const [active, setActive] = useState(0)

  const selected = useMemo(() => wards.find((w) => String(w.id) === String(value)), [wards, value])

  // Ruangan nonaktif hanya muncul bila sedang terpilih (mis. saat mengubah data lama)
  const available = useMemo(() => wards.filter((w) => w.is_active !== false || (selected && w.id === selected.id)), [wards, selected])

  // Sinkronkan teks dengan pilihan dari luar (ruangan terakhir, mode ubah, reset form)
  useEffect(() => {
    if (selected) setQuery(selected.name)
    else if (!String(value ?? '') && !typing.current) setQuery('')
    typing.current = false
  }, [selected, value])

  const options = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!filtering || !q) return available
    const hit = available.filter((w) => w.name.toLowerCase().includes(q) || `level ${w.level}`.includes(q))
    return hit.sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)))
  }, [available, query, filtering])

  useEffect(() => {
    inputRef.current?.setCustomValidity(required && !selected ? 'Pilih ruangan dari daftar' : '')
  }, [required, selected])

  useEffect(() => {
    if (!open || !listRef.current) return
    listRef.current.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  function choose(w) {
    typing.current = false
    onChange(String(w.id))
    setQuery(w.name)
    setFiltering(false)
    setOpen(false)
  }

  function handleInput(e) {
    const v = e.target.value
    typing.current = true
    setQuery(v)
    setFiltering(true)
    setOpen(true)
    setActive(0)
    const exact = available.find((w) => w.name.toLowerCase() === v.trim().toLowerCase())
    onChange(exact ? String(exact.id) : '')
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) setOpen(true)
      else setActive((i) => Math.min(i + 1, options.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' && open) {
      e.preventDefault() // jangan kirim form saat memilih ruangan
      if (options[active]) choose(options[active])
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      setOpen(false)
    }
  }

  function handleBlur() {
    setOpen(false)
    setFiltering(false)
    typing.current = false
    if (selected) {
      setQuery(selected.name)
      return
    }
    // Bila hanya satu ruangan yang cocok dengan ketikan, pilih otomatis
    const q = query.trim().toLowerCase()
    if (q) {
      const hit = available.filter((w) => w.name.toLowerCase().includes(q))
      if (hit.length === 1) choose(hit[0])
    }
  }

  return (
    <div className="combo">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${options[active].id}` : undefined}
        autoComplete="off"
        value={query}
        placeholder={placeholder}
        required={required}
        onChange={handleInput}
        onFocus={(e) => {
          setFiltering(false)
          setOpen(true)
          e.target.select()
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
      <span className="combo-caret" aria-hidden="true">
        ▾
      </span>
      {open && (
        <ul className="combo-list" id={listId} role="listbox" ref={listRef}>
          {options.length === 0 && <li className="combo-empty">Ruangan tidak ditemukan</li>}
          {options.map((w, i) => (
            <li
              key={w.id}
              id={`${listId}-${w.id}`}
              role="option"
              aria-selected={selected?.id === w.id}
              data-active={i === active}
              className={`combo-item${i === active ? ' active' : ''}${selected?.id === w.id ? ' selected' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(w)}
            >
              <span>
                {w.name}
                {w.is_active === false ? ' (nonaktif)' : ''}
              </span>
              <small>Level {w.level}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
