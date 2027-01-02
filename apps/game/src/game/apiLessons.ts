import { cropInfo } from './crops.ts'
import { tokenizeQuery } from './apiSearch.ts'
import type { Language } from './language.ts'

export const rowProperties = {
  state: 'Growth stage',
  soil: 'Soil type',
  fertility: 'Fertility',
}
export type RowProperty = keyof typeof rowProperties

export type Lesson = {
  id: string
  title: string
  icon: string
  description: string
  concept: string
  keywords: string
  // Shown in place of a video that does not match the lesson.
  image?: { src: string; cutout?: boolean }
  more?: { title: string; sections: number[][]; explanation: string }
}

// Backticks mark individual API names and values in the explanations.
export function lessonsFor(language: Language, farm = false): Lesson[] {
  const python = language === 'python'
  const ready = python ? 'row.is_ready' : 'row.isReady'
  const pair = python ? 'tractor.work_pair' : 'tractor.workPair'
  const canWork = python ? 'tractor.can_work' : 'tractor.canWork'
  const hasRipe = python ? 'field.has_ripe' : 'field.hasRipe'
  const lessons: Lesson[] = [
    {
      id: 'cultivate',
      title: 'Cultivate a row',
      icon: 'sprout',
      description:
        'Watch the soil turn dark behind the cultivator. When all five sections are tilled, the row is ready for seeds.',
      concept:
        'The API gives you commands to control the tractor. Use `tractor.move` to go one section left or right. Then `tractor.work` uses the attached tool on that section.',
      keywords: 'prepare plow plough till attachment.cultivator movement',
    },
    {
      id: 'plant',
      title: 'Plant wheat',
      icon: 'wheat',
      description: `The seeder leaves green shoots in the tilled soil. Wheat seeds cost $${cropInfo.wheat.seed} for the whole row. You pay when you plant the first section.`,
      concept:
        'A variable is a name for a value you want to use again. You could call one row from `field.rows` simply `row`. The choice `Crop.Wheat` tells the seeder what to plant.',
      keywords: 'sowing seeds variables attachment.seeder',
    },
    {
      id: 'stage',
      title: 'Check the growth stage',
      icon: 'sunflower',
      description:
        'Watch the label change as the row goes from bare soil to tilled soil, then from green shoots to ripe wheat.',
      concept:
        'The dot in `row.state` lets you read a detail about the row. That detail is called a property. Try a different row or property below to see its value on your field.',
      keywords:
        'variables field.rows row.index row.soil row.fertility soil type growing inspect read',
    },
    {
      id: 'harvest',
      title: 'Harvest the crop',
      icon: 'barley',
      description:
        'Wheat usually ripens overnight. The harvester cuts the golden wheat, and the last section sends the crop to storage.',
      concept:
        'A condition is a yes-or-no check. `' +
        ready +
        '` tells you whether a row is ripe. How could you use that answer to skip rows that are still growing?',
      keywords: 'conditions if collect crates attachment.harvester',
    },
    {
      id: 'resume',
      title: 'Finish a partial row',
      icon: 'corn',
      description:
        'The first two sections already have seeds. Watch the red tractor cross them before the seeder starts planting again.',
      concept:
        '`row.completed` counts finished sections. `tractor.route` gives directions for reaching and covering the unfinished ground.',
      keywords: 'resume interrupted partial progress for loop row.seed',
      more: {
        title: 'Why five moves for three sections?',
        sections: [[1, 2]],
        explanation:
          'The tractor starts at the left edge. It has to cross sections 1 and 2 to reach section 3, so all five moves cost time and fuel. A loop can repeat the same check at each step. Does this section still need seeds? The value of `row.seed` tells you which crop you already paid for.',
      },
    },
    {
      id: 'wide',
      title: 'Work two rows at once',
      icon: 'oats',
      description:
        'The wide harvester cuts two strips side by side. Each pass covers the same section of the current row and the row immediately below it.',
      concept:
        '`field.wide` tells you whether the tractor can use wide tools. The paired action is called `' +
        pair +
        '`.',
      keywords: 'wide implements work pair matching progress adjacent rows',
      more: {
        title: 'What makes two rows a match?',
        sections: [
          [1, 2],
          [2, 3],
        ],
        explanation:
          'Here each row has two finished sections, but only section 2 lines up. Finish uneven rows separately. For a paired harvest, both crops also need to be ripe and use the same cutting attachment. In the field, `' +
          canWork +
          '` can check the pair before you start.',
      },
    },
  ]
  if (!farm) return lessons
  // The recorded videos show a tractor harvesting, which farms no longer allow.
  const onFarm: Record<string, Partial<Lesson>> = {
    harvest: {
      image: { src: '/farm/harvesters/grain.webp', cutout: true },
      description:
        'Wheat usually ripens overnight. Your grain combine leaves the parking yard, cuts the ripe wheat and sends each finished row to storage. Tractors on your farm cannot harvest. In a script of its own, you control the combine with the `harvester` object.',
      concept:
        'A condition is a yes-or-no check. `' +
        hasRipe +
        '` tells you whether any row is ripe. How could you use that answer to send the combine with `farm.harvest` only when there is wheat to collect?',
      keywords: 'conditions if collect crates combine machine ' + ready,
    },
    wide: {
      image: { src: '/shop/wide.webp' },
      description:
        'Wide implements let the tractor cultivate, plant or water two rows side by side. Each pass covers the same section of the current row and the row immediately below it.',
    },
  }
  return lessons.map((lesson) => {
    const { more } = lesson
    return {
      ...lesson,
      ...onFarm[lesson.id],
      ...(more && {
        more: {
          ...more,
          explanation: more.explanation.replace(
            ' For a paired harvest, both crops also need to be ripe and use the same cutting attachment.',
            '',
          ),
        },
      }),
    }
  })
}

export function searchLessons(lessons: Lesson[], query: string) {
  const tokens = tokenizeQuery(query)
  if (!tokens.length) return lessons
  return lessons.filter(({ title, description, concept, keywords, more }) => {
    const text = [
      'lesson video guide',
      title,
      description,
      concept,
      keywords,
      more && 'advanced',
      more?.title,
      more?.explanation,
    ]
      .join(' ')
      .toLowerCase()
    return tokens.every((token) => text.includes(token))
  })
}
