import { CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { python } from '@codemirror/lang-python'
import { javascript } from '@codemirror/lang-javascript'
import { farmCompletions, helperCompletions } from '../src/game/completions.ts'
import { gameCompletions, gameCompletionsFor } from '../src/game/gameCompletions.ts'
import { fleetCompletions, type FleetContext } from '../src/game/fleetCompletions.ts'
import type { Language } from '../src/game/language.ts'
import { MAX_CODE } from '../src/game/farm.ts'

const syntax = { python: python(), typescript: javascript({ typescript: true }) }
const members = { python: farmCompletions('python'), typescript: farmCompletions('typescript') }

// Exercise the editor completion sources without mounting a browser view.
export async function suggestions(
  code: string,
  pos: number,
  language: Language,
  helpers?: string[],
  fleet?: FleetContext,
) {
  let state = EditorState.create({ doc: code, extensions: syntax[language] })
  if (code.length <= MAX_CODE && syntaxTree(state).length < pos) {
    // Without an EditorView, publish the extended parse to ifNotIn ourselves.
    ensureSyntaxTree(state, pos, Infinity)
    state = state.update({}).state
  }
  const context = new CompletionContext(state, pos, true)
  const names = helperCompletions(context, helpers) ?? fleetCompletions(context, fleet)
  const methods = fleet ? farmCompletions(language, fleet.role, () => fleet) : members[language]
  const values = fleet ? gameCompletionsFor(fleet.role) : gameCompletions
  const results: (CompletionResult | null)[] = names
    ? [names]
    : await Promise.all([methods(context), values(context)])
  return results.flatMap(
    (result) =>
      result?.options.map((option) => ({
        from: result.from,
        to: result.to ?? pos,
        text: typeof option.apply === 'string' ? option.apply : undefined,
        label: option.label,
        detail: option.detail,
        info: typeof option.info === 'string' ? option.info : undefined,
        type: option.type,
      })) ?? [],
  )
}
