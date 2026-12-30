import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { targetLanguageOptions } from '../../../features/settings/languageOptions.js'
import './LanguagePicker.css'

const paths = {
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
  check: 'm4 12 5 5L20 6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

function LanguageList({ side, current, other, label, onChoose, close }) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState('')
  const search = useRef(null)
  const filter = query.trim().toLocaleLowerCase(i18n.language)
  const rows = targetLanguageOptions.filter(option => option.value !== other)
    .map(({ value }) => ({ code: value, name: label(value) }))
    .filter(row => row.name.toLocaleLowerCase(i18n.language).includes(filter) || row.code.startsWith(filter))
    .sort((a, b) => a.name.localeCompare(b.name, i18n.language))

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) search.current.focus({ preventScroll: true })
  }, [])

  function handleKey(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key === 'Enter' && event.target === search.current) {
      event.preventDefault()
      if (filter && rows.length) onChoose(rows[0].code)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [search.current, ...event.currentTarget.querySelectorAll('.quick-choose')]
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = Math.max(0, items.indexOf(event.target))
    items[(index + step + items.length) % items.length].focus()
  }

  return (
    <div className="quick-picker" role="dialog" aria-label={t('quick.' + side)}
      onKeyDown={handleKey}>
      <label className="quick-search">
        <Icon name="search" />
        <input ref={search} type="search" placeholder={t('quick.search')} aria-label={t('quick.search')}
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="quick-options">
        {!rows.length && <p role="status">{t('quick.notFound')}</p>}
        {rows.map(({ code, name }) => (
          <div className="quick-option" key={code} data-language={code}>
            <button type="button" className="quick-choose" aria-pressed={current === code} onClick={() => onChoose(code)}>
              {name}
              {current === code && <Icon name="check" />}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function LanguagePicker({ source, target, onSelect, onSwap }) {
  const { t, i18n } = useTranslation()
  const names = new Intl.DisplayNames(i18n.language, { type: 'language' })
  const label = code => {
    const name = names.of(code)
    return name.charAt(0).toLocaleUpperCase(i18n.language) + name.slice(1)
  }
  const [menu, setMenu] = useState(null)
  const root = useRef(null)

  useEffect(() => {
    if (!menu) return
    function outside(event) {
      if (!root.current?.contains(event.target)) setMenu(null)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [menu])

  function close() {
    root.current.querySelector('.quick-' + menu)?.focus({ preventScroll: true })
    setMenu(null)
  }

  function picker(side) {
    const input = side === 'source'
    const open = menu === side
    const value = input ? source : target
    const title = label(value)
    return (
      <div className="quick-anchor">
        <button type="button" className={'quick-trigger quick-' + side}
          aria-label={t('quick.' + side) + ' · ' + title} title={title}
          aria-haspopup="dialog" aria-expanded={open}
          onClick={() => setMenu(open ? null : side)}>
          <span>{value.toUpperCase()}</span>
        </button>
        {open && (
          <LanguageList side={side} current={value} other={input ? target : source} label={label}
            close={close} onChoose={code => {
              close()
              if (input) onSelect(code, target)
              else onSelect(source, code)
            }} />
        )}
      </div>
    )
  }

  return (
    <div ref={root} className="quick-pair">
      {picker('source')}
      <button type="button" className="quick-swap" title={t('quick.swap')} aria-label={t('quick.swap')}
        onClick={() => {
          setMenu(null)
          onSwap()
        }}>
        <Icon name="swap" />
      </button>
      {picker('target')}
    </div>
  )
}
