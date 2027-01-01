import { useEffect, useState } from 'react'
import { copySnippet } from '@/game/apiSearch'

/** Copies text and returns a label that reports the result for two seconds. */
export function useCopy(text: string, label: string) {
  const [result, setResult] = useState('')
  useEffect(() => setResult(''), [text])
  useEffect(() => {
    if (!result) return
    const timer = window.setTimeout(() => setResult(''), 2000)
    return () => window.clearTimeout(timer)
  }, [result])
  async function copy() {
    // The text stays selectable when the browser blocks the clipboard.
    setResult((await copySnippet(text)) === 'manual' ? 'Copy it by hand' : 'Copied')
  }
  return [result || label, copy] as const
}
