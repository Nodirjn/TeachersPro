import { chromium, devices } from 'playwright'
const browser = await chromium.launch()
const page = await browser.newPage({ ...devices['iPhone 13'] })
const out = process.argv[2]
for (const [name, path] of [['home','/'],['courses','/courses'],['course','/course/enterprise-a2'],['unit','/units/3'],['lesson','/lessons/7'],['activity','/activities/4'],['progress','/progress'],['more','/more']]) {
  await page.goto('http://localhost:5173' + path)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/${name}.png` })
}
await browser.close()
