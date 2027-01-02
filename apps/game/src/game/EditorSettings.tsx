import { useLayoutEffect, useRef, useState } from 'react'
import { KeyCode, KeyMod } from 'monaco-editor/editor'
import { X } from 'lucide-react'

const storage = 'acreos:monaco'
const shortcuts = {
  'Ctrl/⌘ Enter': KeyMod.CtrlCmd | KeyCode.Enter,
  'Ctrl/⌘ S': KeyMod.CtrlCmd | KeyCode.KeyS,
  'Shift Enter': KeyMod.Shift | KeyCode.Enter,
  'Alt Enter': KeyMod.Alt | KeyCode.Enter,
  'Ctrl/⌘ Shift Enter': KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter,
  F4: KeyCode.F4,
  F5: KeyCode.F5,
  F6: KeyCode.F6,
  F7: KeyCode.F7,
  F9: KeyCode.F9,
  'Shift F5': KeyMod.Shift | KeyCode.F5,
  'Shift F9': KeyMod.Shift | KeyCode.F9,
  Unassigned: 0,
}
export const commands = {
  run: 'Run or pause',
  preview: 'Preview',
  save: 'Save',
  api: 'API reference',
  breakpoint: 'Toggle breakpoint',
}
type Command = keyof typeof commands
type Shortcut = keyof typeof shortcuts
const defaults = {
  fontSize: 14,
  wrap: true,
  minimap: false,
  sticky: false,
  hints: true,
  keys: {
    run: 'Ctrl/⌘ Enter',
    preview: 'Shift F5',
    save: 'Ctrl/⌘ S',
    api: 'F7',
    breakpoint: 'F9',
  } as Record<Command, Shortcut>,
}
export type Settings = typeof defaults
const commandIds = Object.keys(commands) as Command[]
export function binding(settings: Settings, command: Command) {
  const key = shortcuts[settings.keys[command]]
  return key ? [key] : []
}
export function readSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? 'null')
    if (
      saved &&
      Number.isInteger(saved.fontSize) &&
      saved.fontSize >= 11 &&
      saved.fontSize <= 24 &&
      ['wrap', 'minimap', 'sticky', 'hints'].every((key) => typeof saved[key] === 'boolean') &&
      commandIds.every((key) => Object.hasOwn(shortcuts, saved.keys?.[key]))
    )
      return saved
  } catch {
    /* Private browsing or a malformed preference. */
  }
  return defaults
}
export function EditorSettings({
  settings,
  change,
  canSave,
  close,
}: {
  close: () => void
  settings: Settings
  change: (s: Settings) => void
  canSave: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(settings)
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  function assign(command: Command, key: Shortcut) {
    const keys = { ...draft.keys }
    const other = commandIds.find((id) => keys[id] === key)
    if (other && key !== 'Unassigned') keys[other] = keys[command]
    keys[command] = key
    setDraft({ ...draft, keys })
  }
  return (
    <dialog
      ref={dialog}
      className="editorOptions"
      aria-label="Editor settings"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <h2>Editor settings</h2>
        <button aria-label="Cancel" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <label>
        Font size{' '}
        <select
          value={draft.fontSize}
          onChange={(e) => setDraft({ ...draft, fontSize: Number(e.target.value) })}
        >
          {Array.from({ length: 14 }, (_, i) => (
            <option value={i + 11} key={i}>
              {i + 11} px
            </option>
          ))}
        </select>
      </label>
      {(['wrap', 'minimap', 'sticky', 'hints'] as const).map((id, i) => (
        <label key={id}>
          {['Word wrap', 'Minimap', 'Sticky scroll', 'Parameter hints'][i]}
          <input
            type="checkbox"
            checked={draft[id]}
            onChange={() => setDraft({ ...draft, [id]: !draft[id] })}
          />
        </label>
      ))}
      <h3>Editor shortcuts</h3>
      {commandIds
        .filter((id) => canSave || id !== 'save')
        .map((id) => (
          <label key={id}>
            {commands[id]}
            <select value={draft.keys[id]} onChange={(e) => assign(id, e.target.value as Shortcut)}>
              {Object.keys(shortcuts).map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </label>
        ))}
      <small>Choosing a shortcut already in use swaps the two bindings.</small>
      <footer>
        <button onClick={() => setDraft(defaults)}>Reset defaults</button>
        <button
          className="apply"
          onClick={() => {
            try {
              localStorage.setItem(storage, JSON.stringify(draft))
            } catch {
              /* Session only. */
            }
            change(draft)
            close()
          }}
        >
          Apply
        </button>
      </footer>
    </dialog>
  )
}
