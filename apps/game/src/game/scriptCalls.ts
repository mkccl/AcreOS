import { parser as javascript } from '@lezer/javascript'
import { parser as python } from '@lezer/python'
import type { Language } from './language.ts'
import type { Program } from './farm.ts'

const typescript = javascript.configure({ dialect: 'ts' })

// Navigation and saved dependencies use the same literal .run(...) arguments.
// Strings containing code and commented-out calls are not links.
export function runCalls(code: string, language: Language) {
  const calls: { literal: string; from: number; to: number; receiver: string }[] = []
  const parser = language === 'typescript' ? typescript : python
  parser.parse(code).iterate({
    enter({ name, node }) {
      if (name !== 'ArgList') return
      const method = node.prevSibling?.lastChild
      let argument = node.getChild('(')?.nextSibling
      while (argument?.name.endsWith('Comment')) argument = argument.nextSibling
      if (
        !method ||
        method.name !== 'PropertyName' ||
        code.slice(method.from, method.to) !== 'run' ||
        !argument ||
        (argument.name !== 'String' && argument.name !== 'TemplateString')
      )
        return
      const literal = code.slice(argument.from + 1, argument.to - 1)
      const receiver = method.prevSibling?.prevSibling
      calls.push({
        literal,
        from: argument.from + 1,
        to: argument.to - 1,
        receiver: receiver ? code.slice(receiver.from, receiver.to) : '',
      })
    },
  })
  return calls
}

export type JobLink = { name: string; machineId?: string; from: number; to: number }

export function jobLinks(code: string, language: Language, programs: Program[]): JobLink[] {
  if (!code.includes('#') || !code.includes('run')) return []
  const links: JobLink[] = []
  for (const { literal, from, to, receiver } of runCalls(code, language)) {
    const file = programs.find((p) => p.scriptId === literal)
    if (!file?.machines?.length) continue
    const machineId =
      /^machines\.(?:tractor|harvester)\(\s*["']((?:tractor|harvester)-[a-z0-9-]+)["']\s*\)$/.exec(
        receiver,
      )?.[1]
    if (machineId && !file.machines.includes(machineId)) continue
    links.push({ name: file.name, machineId, from, to })
  }
  return links
}

export function jobAt(links: JobLink[], offset: number) {
  return links.find(({ from, to }) => offset >= from && offset < to)
}
