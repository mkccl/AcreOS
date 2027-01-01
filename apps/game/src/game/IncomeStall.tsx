import { ArrowRight, TrendingDown } from 'lucide-react'
import { money, type Farm } from './farm'
import { incomeStall, STALL_DAYS } from './incomeStall'
import { upkeep } from './growing'
import { itemInfo } from './industry'

/** Short notice beside the field. Opens Schedules, which explains the fix. */
export function IncomeStallNotice({ farm, open }: { farm: Farm; open: (tab: 'programs') => void }) {
  const stall = incomeStall(farm)
  if (!stall) return null
  return (
    <button className="jobLink eventNotice" data-kind="stall" onClick={() => open('programs')}>
      <TrendingDown />
      <span>
        <b>Income has stalled</b>
        <small>
          {itemInfo[stall.item].name} {stall.cut}% below its usual price
        </small>
      </span>
    </button>
  )
}

export function IncomeStallHelp({
  farm,
  busy,
  load,
}: {
  farm: Farm
  busy: boolean
  load: () => void
}) {
  const stall = incomeStall(farm)
  if (!stall) return null
  const { item, cut, net } = stall
  return (
    <div className="routineUpdate" role="status">
      <p className="warning">
        Income has stalled. Over the last {STALL_DAYS} days your crops{' '}
        {net < 0 ? 'lost ' + money(-net) : net > 0 ? 'earned only ' + money(net) : 'earned nothing'}{' '}
        after seed and upkeep.
      </p>
      <p>
        {itemInfo[item].name}: today’s price is {cut}% lower because of your recent sales. It
        recovers 12 points on each day you sell none. Upkeep costs {money(upkeep(farm))} tonight.
        Rotate crops, or start from Farm manager, which rotates corn, carrots and wheat. After
        loading it, choose <b>Update</b> on your saved script.
      </p>
      <button type="button" className="smallButton" disabled={busy} onClick={load}>
        Load Farm manager <ArrowRight />
      </button>
    </div>
  )
}
