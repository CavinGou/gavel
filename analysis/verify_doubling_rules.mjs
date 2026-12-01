import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const catalog = JSON.parse(readFileSync('analysis/extracted/items.json', 'utf8'))
const itemByName = new Map(catalog.map((item) => [item.name, item]))

const result = {}
for (const venue of ['shell', 'coral', 'pearl']) {
  const games = JSON.parse(
    gunzipSync(readFileSync(`analysis/extracted/games-${venue}.json.gz`)).toString('utf8'),
  )
  let doublingGames = 0
  let baseMatches = 0
  let doubledMatches = 0
  const examples = []

  for (const game of games) {
    if (
      !game.doubling
      || (!game.doubling.purple && !game.doubling.gold)
      || !game.realValue
      || !game.items?.length
    ) continue

    doublingGames += 1
    let base = 0
    let doubled = 0
    let missing = false

    for (const item of game.items) {
      const definition = itemByName.get(String(item.name || '').replace(/!$/, ''))
      if (!definition) {
        missing = true
        continue
      }
      base += definition.price
      const affected = (
        (game.doubling.purple && item.quality === 'purple')
        || (game.doubling.gold && item.quality === 'gold')
      )
      doubled += affected ? definition.price * 2 : definition.price
    }

    if (missing) continue
    if (base === game.realValue) baseMatches += 1
    if (doubled === game.realValue) doubledMatches += 1
    if (examples.length < 3 && doubled === game.realValue) {
      examples.push({
        game: game.index,
        purple: game.doubling.purple,
        gold: game.doubling.gold,
        base,
        doubled,
        officialValue: game.realValue,
      })
    }
  }

  result[venue] = { doublingGames, baseMatches, doubledMatches, examples }
}

console.log(JSON.stringify(result, null, 2))
