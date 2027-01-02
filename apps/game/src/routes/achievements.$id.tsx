import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { PixelButton } from '@/components/ui/pixel-button'
import { CardPicture } from '@/game/AchievementArt'
import { findAchievement, titleOf } from '@/game/achievements'
import { achievementHead, cardImage, readDetails } from '@/game/achievementShare'
import { useCopy } from '@/lib/useCopy'
import '@/components/models/gallery.css'

export const Route = createFileRoute('/achievements/$id')({
  validateSearch: readDetails,
  beforeLoad: ({ params }) => {
    if (!findAchievement(params.id)) throw notFound()
  },
  head: ({ params, match }) => {
    const achievement = findAchievement(params.id)
    return achievement ? achievementHead(achievement, readDetails(match.search)) : {}
  },
  component: AchievementPage,
  notFoundComponent: Missing,
})

function AchievementPage() {
  const achievement = findAchievement(Route.useParams().id)!
  // The router keeps values that failed the check, so read only the good ones here too.
  const details = readDetails(Route.useSearch())
  return (
    <main className="gallery cardPage">
      <div className="gallery-content">
        <CardPicture
          achievement={achievement}
          details={details}
          poster={cardImage(achievement.id)}
        />
        <h1>{titleOf(achievement)}</h1>
        <p className="cardText">
          {achievement.earned} AcreOS is a farming game where your Python or TypeScript drives the
          tractors. It runs in the browser.
          {details.seed && ` Start a new farm with the seed ${details.seed} to get the same land.`}
        </p>
        <div className="cardActions">
          <Link className="pixel-button" data-tone="primary" to="/">
            Play AcreOS
          </Link>
          {details.seed && <CopySeed seed={details.seed} />}
        </div>
      </div>
    </main>
  )
}

function CopySeed({ seed }: { seed: string }) {
  const [label, copy] = useCopy(seed, 'Copy seed ' + seed)
  return (
    <PixelButton onClick={copy}>
      <span aria-live="polite">{label}</span>
    </PixelButton>
  )
}

function Missing() {
  return (
    <main className="gallery cardPage">
      <div className="gallery-content">
        <h1>No such packet</h1>
        <p className="cardText">This link doesn’t match an achievement. Check that it is complete.</p>
        <div className="cardActions">
          <Link className="pixel-button" data-tone="primary" to="/">
            Play AcreOS
          </Link>
        </div>
      </div>
    </main>
  )
}
