import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { parseSearchWith } from '@tanstack/react-router'
import { achievements, findAchievement } from '../src/game/achievements.ts'
import {
  achievementHead,
  achievementUrl,
  cardImage,
  detailsOf,
  readDetails,
  shareLinks,
} from '../src/game/achievementShare.ts'

const origin = 'https://play.acreos.hivedale.com'
const open = (url: string) => readDetails(parseSearchWith(JSON.parse)(new URL(url).search))

test('a shared link carries exactly the details left on the card', () => {
  const earned = { id: 'furrow', season: 2, day: 41, seed: 'FOX-91', unseen: true }
  for (const farm of ['Clover Creek', '42', 'true', '1E5', 'A & B = ü?', '"Quoted"', '{}'])
    for (const seed of ['FOX-91', '1234', '1E5', undefined]) {
      const details = detailsOf({ ...earned, seed }, farm)
      const url = achievementUrl(origin, 'furrow', details)
      assert.ok(url.startsWith(origin + '/achievements/furrow?'))
      assert.deepEqual(open(url), details, url)
    }
  const bare = achievementUrl(origin, 'furrow', detailsOf(earned, undefined, false))
  assert.deepEqual(open(bare), { day: 41, season: 2 })
  assert.doesNotMatch(bare, /FOX|farm/)
})

test('an edited link cannot put anything but plain details on the page', () => {
  assert.deepEqual(readDetails({ farm: {}, seed: ['A'], day: -1, season: '2' }), {})
  assert.deepEqual(readDetails({ day: 1e9, season: 1.5, seed: 'no spaces!' }), {})
  const long = readDetails({ farm: '  Long\n\u202Ename '.repeat(20) }).farm!
  assert.ok(long.length <= 24)
  assert.doesNotMatch(long, /[\n\u202E]/)
})

test('posts quote the link and name the achievement', () => {
  const a = findAchievement('furrow')!
  const url = achievementUrl(origin, a.id, { farm: 'A & B', season: 1 })
  const { x, facebook } = shareLinks(a, url)
  assert.equal(new URL(x).searchParams.get('url'), url)
  assert.match(new URL(x).searchParams.get('text')!, /^I found “Hello, Furrow” in AcreOS\./)
  assert.equal(new URL(facebook).searchParams.get('u'), url)
  // X counts a link as 23 characters, whatever its length.
  for (const each of achievements) {
    const text = new URL(shareLinks(each, url).x).searchParams.get('text')!
    assert.ok(text.length + 24 <= 280, each.id)
  }
})

test('the preview address keeps the details and nothing else in the preview does', () => {
  const details = { farm: 'Clover Creek', seed: 'FOX-91', day: 41, season: 2 }
  const { meta, links } = achievementHead(findAchievement('furrow')!, details)
  const address = { property: 'og:url', content: achievementUrl(origin, 'furrow', details) }
  assert.deepEqual(meta.filter((m) => JSON.stringify(m).includes('Clover')), [address])
  assert.equal(links[0].href, origin + '/achievements/furrow')
})

test('every achievement has a preview picture of the size its page promises', () => {
  for (const a of achievements) {
    const jpeg = readFileSync(new URL('../public' + cardImage(a.id), import.meta.url))
    const frame = jpeg.findIndex((byte, i) => byte === 0xff && jpeg[i + 1] === 0xc0)
    assert.deepEqual([jpeg.readUInt16BE(frame + 7), jpeg.readUInt16BE(frame + 5)], [1200, 630], a.id)
    const { meta, links } = achievementHead(a)
    const content = (name: string) => meta.find((m) => 'property' in m && m.property === name)
    assert.deepEqual(content('og:image'), {
      property: 'og:image',
      content: origin + cardImage(a.id),
    })
    assert.equal(links[0].href, origin + '/achievements/' + a.id)
  }
})
