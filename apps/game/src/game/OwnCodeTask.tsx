import { useState } from 'react'
import { ArrowRight, ChevronDown, Code, Sprout } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { languages, type Language } from './language'
import type { OwnCodeTask } from './ownCode'
import './ownCode.css'

export type TaskActions = {
  task: OwnCodeTask
  write: () => void
  solve: () => void
}

export function TaskHint({ text }: { text: string }) {
  return text
    .split(/(`[^`]+`)/)
    .map((part, i) => (i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part))
}

export function SolutionLink({ solve, disabled }: { solve: () => void; disabled?: boolean }) {
  return (
    <button className="solutionLink" disabled={disabled} onClick={solve}>
      Show a solution
    </button>
  )
}

export function TaskCard({ task, write, solve }: TaskActions) {
  const [open, setOpen] = useState(true)
  return (
    <section className="taskCard" aria-label="Next task">
      <h2>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          <Sprout aria-hidden="true" />
          <span>{task.title}</span>
          <ChevronDown aria-hidden="true" />
        </button>
      </h2>
      {open && (
        <>
          <p>{task.goal}</p>
          <p className="taskHint">
            <TaskHint text={task.hint} />
          </p>
          <div className="taskActions">
            <button className="jobLink" onClick={write}>
              <Code aria-hidden="true" />
              <span>Write the script</span>
              <ArrowRight aria-hidden="true" />
            </button>
            <SolutionLink solve={solve} />
          </div>
        </>
      )}
    </section>
  )
}

export function TaskSolution({
  task,
  code,
  language,
  load,
}: {
  task: OwnCodeTask
  code: string
  language: Language
  load: () => void
}) {
  return (
    <>
      <h2>{task.title}</h2>
      <p>
        {task.goal} Here is one way to do it. You can load it into {languages[language].file} or go
        back and write your own.
      </p>
      <pre className="taskSolution" tabIndex={0} aria-label="Solution script">
        {code}
      </pre>
      <Button className="primary" onClick={load}>
        Load this script
      </Button>
    </>
  )
}
