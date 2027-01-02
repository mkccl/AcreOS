import { useId, useMemo } from 'react'
import type { Program } from './farm'
import { languages } from './language'
import { countLines } from './programLibrary'
import {
  bundleOutcome,
  bundleRole,
  planBundle,
  type BundledScript,
  type BundlePlan,
  type BundleTarget,
  type ScriptBundle,
} from './scriptBundle'
import './scriptShare.css'

function describe(script: BundledScript, kind = script.kind) {
  const lines = countLines(script.code)
  return `${bundleRole(script, kind)} · ${languages[script.language].name} · ${lines} ${lines === 1 ? 'line' : 'lines'}`
}

export function useBundlePlan(
  programs: Program[],
  bundle: ScriptBundle | undefined,
  target: BundleTarget | undefined,
  name: string,
) {
  const farm = target?.farm
  const fieldId = target?.fieldId
  // Callers rebuild the drafts array on every render.
  const drafts = JSON.stringify(target?.drafts ?? [])
  return useMemo(
    () =>
      bundle && farm
        ? planBundle(programs, bundle, { farm, fieldId, drafts: JSON.parse(drafts) }, name)
        : undefined,
    [programs, bundle, farm, fieldId, drafts, name],
  )
}

export const addBundleLabel = (bundle: ScriptBundle) =>
  bundle.scripts.length === 1 ? 'Add script' : `Add ${bundle.scripts.length} scripts`

export function bundleHint(bundle: ScriptBundle) {
  const helpers = bundle.scripts.some((s) => s.helper)
  return (
    'Nothing runs or gets scheduled.' +
    (bundle.scripts.length > 1 ? ' References between these files are updated.' : '') +
    (helpers ? ' Helpers are turned on under names your other scripts do not use.' : '')
  )
}

// Lists every file in a bundle. With a plan, it also shows where each one lands.
export function BundleReview({ bundle, plan }: { bundle: ScriptBundle; plan?: BundlePlan }) {
  const count = bundle.scripts.length
  return (
    <section className="bundleReview" aria-label="Included scripts">
      <p className="bundleHeading">
        {count === 1 ? '1 included script' : `${count} included scripts`}
      </p>
      {bundle.scripts.map((script, i) => {
        const planned = plan?.scripts[i]
        return (
          <details key={script.name} open={i === 0}>
            <summary>
              <b>{script.name}</b>
              {planned && planned.name !== script.name && <> → {planned.name}</>}
              <small>
                {describe(script, planned?.kind ?? script.kind)}
                {planned && ' · ' + bundleOutcome(planned)}
              </small>
            </summary>
            <pre tabIndex={0} aria-label={`Code for ${script.name}`}>
              <code>{script.code}</code>
            </pre>
          </details>
        )
      })}
      {plan?.warnings.map((text) => (
        <p key={text} className="bundleWarning" role="status">
          {text}
        </p>
      ))}
      {plan?.notes.map((text) => (
        <p key={text} className="bundleNote">
          {text}
        </p>
      ))}
    </section>
  )
}

// Practice and challenges hold one script, so the player picks which file to load.
export function BundlePicker({
  bundle,
  index,
  onChange,
}: {
  bundle: ScriptBundle
  index: number
  onChange: (index: number) => void
}) {
  const id = useId()
  const script = bundle.scripts[index] ?? bundle.scripts[0]
  const others = bundle.scripts.length - 1
  return (
    <section className="bundleReview" aria-label="Included scripts">
      <p className="bundleNote">
        This link holds{' '}
        {others
          ? `${bundle.scripts.length} scripts, and this editor takes one. Choose the file to load as a plain script. The rest stay out, so any calls to them will not work here.`
          : `a ${bundleRole(script).toLowerCase()}. This editor loads it as a plain script, so commands made for that role may fail.`}{' '}
        To keep everything, open the link on the main menu and add it to a farm.
      </p>
      {others > 0 && (
        <label htmlFor={id} className="bundlePick">
          File to load
          <select id={id} value={index} onChange={(e) => onChange(Number(e.target.value))}>
            {bundle.scripts.map((s, i) => (
              <option key={s.name} value={i}>
                {s.name} · {bundleRole(s)} · {languages[s.language].name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="bundleFile">
        <p className="bundleHeading">
          <b>{script.name}</b> <small>{describe(script)}</small>
        </p>
        <pre tabIndex={0} aria-label={`Code for ${script.name}`}>
          <code>{script.code}</code>
        </pre>
      </div>
    </section>
  )
}
