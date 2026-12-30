import { readFile } from 'node:fs/promises'
import { addChallenge, addEntry, expect, test, unique } from './helpers'

// far from UTC, where the date is often already tomorrow's
const timeZone = 'Australia/Sydney'
test.use({ timezoneId: timeZone })

/** `yyyy-MM-dd` in Sydney, some days from now */
const sydneyDate = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone })

test('a challenge opens at midnight where the dancer is, even on a page left open', async ({
  page,
}) => {
  await page.clock.install()
  await addChallenge(page, unique('Midnight'))

  // starts tomorrow
  const start = sydneyDate(1)
  await page.getByRole('button', { name: 'Edit' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Starts/).fill(start)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByLabel('Amount')).toBeHidden()

  // a minute before midnight it's still closed; a minute after, it's open
  const [year, month, day] = start.split('-').map(Number)
  const midnight = await page.evaluate(
    ([y, m, d]) => new Date(y!, m! - 1, d).getTime(),
    [year!, month!, day!],
  )
  const now = await page.evaluate(() => Date.now())
  await page.clock.fastForward(midnight - now - 60_000)
  // whatever the database sends after waking has landed, so only the clock can open it
  await new Promise((resolve) => setTimeout(resolve, 3000))
  await expect(page.getByLabel('Amount')).toBeHidden()
  await page.clock.fastForward(120_000)
  await expect(page.getByLabel('Amount')).toBeVisible()
})

test('downloaded entries have the time where the organiser is', async ({ page }) => {
  await addChallenge(page, unique('Download'))
  await addEntry(page, 'Red Team', 'Ada', 25)
  await page.getByRole('link', { name: 'Stats' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'all entries (csv)' }).click()
  const csv = await readFile(await (await download).path(), 'utf8')
  const [date] = csv.split('\n')[1]!.split(',')
  expect(date).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
  const local = new Date().toLocaleString('sv-SE', { timeZone }).slice(0, 13)
  expect(date!.slice(0, 13)).toBe(local)
})
