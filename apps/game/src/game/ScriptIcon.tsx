import type { Language } from './language'

export function ScriptIcon({ language }: { language: Language }) {
  if (language === 'typescript')
    return (
      <span aria-hidden="true" className="tsIcon">
        TS
      </span>
    )
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#66b7ee"
        d="M12 1C6 1 6 3 6 5v2h6v1H4C0 8 0 16 4 16h1v-2c0-2 2-3 4-3h6c2 0 3-1 3-3V5c0-3-1-4-6-4"
      />
      <path
        fill="#ffd45c"
        d="M12 23c6 0 6-2 6-4v-2h-6v-1h8c4 0 4-8 0-8h-1v2c0 2-2 3-4 3H9c-2 0-3 1-3 3v3c0 3 1 4 6 4"
      />
      <g fill="#222">
        <circle cx="9" cy="4" r="1" />
        <circle cx="15" cy="20" r="1" />
      </g>
    </svg>
  )
}
