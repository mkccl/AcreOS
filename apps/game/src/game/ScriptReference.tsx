import { Popover } from '@base-ui/react/popover'
import { ChevronDown, Code2, Copy, Link2 } from 'lucide-react'
import { useState } from 'react'
import type { Slot } from '../lib/saves'
import type { Machine } from './machines'
import { copySnippet } from './apiSearch'
import { jobHash, machineCall } from './scriptReferences'

export function ScriptReference({
  scriptId,
  unit,
  slot,
}: {
  scriptId: string
  unit?: Machine
  slot: Slot | null
}) {
  const [status, setStatus] = useState('')
  const [manual, setManual] = useState('')
  const call = unit && machineCall(unit, scriptId)
  async function copy(text: string, label: string) {
    const method = await copySnippet(text)
    setManual(method === 'manual' ? text : '')
    setStatus(method === 'manual' ? 'Select the text below to copy it.' : label + ' copied')
  }
  return (
    <Popover.Root
      onOpenChange={() => {
        setManual('')
        setStatus('')
      }}
    >
      <Popover.Trigger
        className="scriptId"
        aria-label={'Script references ' + scriptId}
        title="Copy script ID, run call or farm link"
      >
        {scriptId}
        <ChevronDown />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={5} align="end" className="scriptRefsPosition">
          <Popover.Popup className="scriptRefs" aria-label="Script references">
            {call && (
              <button onClick={() => copy(call, 'Run call')}>
                <Code2 />{' '}
                <span>
                  Copy run call<code>{call}</code>
                </span>
              </button>
            )}
            <button onClick={() => copy(scriptId, 'Script ID')}>
              <Copy /> Copy script ID <code>{scriptId}</code>
            </button>
            {slot && unit && (
              <button
                onClick={() =>
                  copy(
                    location.origin + location.pathname + jobHash(slot, unit.id, scriptId),
                    'Farm link',
                  )
                }
              >
                <Link2 />{' '}
                <span>
                  Copy link to script<small>Opens this job in your saved farm.</small>
                </span>
              </button>
            )}
            {status && <p role="status">{status}</p>}
            {manual && (
              <input
                readOnly
                aria-label="Copy manually"
                value={manual}
                onFocus={(event) => event.target.select()}
              />
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
