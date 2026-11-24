import { expect, test } from '@playwright/test'

const SHOTS = 'test-results/screens'

test('학습: 레슨 경로와 이동, 직접 해 보기 → 비교 화면', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /기준선/ })).toBeVisible()
  const steps = page.locator('.path .step')
  await expect(steps).toHaveCount(6)
  await expect(page.locator('.sec h3').first()).toHaveText('한 줄 목표')
  await page.getByRole('button', { name: '다음 레슨 →' }).click()
  await expect(page.getByRole('heading', { name: /기본 RAG/ })).toBeVisible()
  await page.getByRole('button', { name: '← 이전' }).click()
  await expect(page.getByRole('heading', { name: /기준선/ })).toBeVisible()
  await page.getByRole('button', { name: /비교 화면에서 묻기 · 입사 첫해/ }).click()
  await expect(page).toHaveURL(/#compare/)
  await expect(page.locator('.card')).toHaveCount(5)
  await expect(page.locator('#q')).toHaveValue(/입사 첫해/)
})

test('학습에서 보낸 질문은 비교 탭에 다시 들어가도 또 묻지 않는다', async ({ page }) => {
  let asks = 0
  await page.route('**/api/ask', (r) => { asks++; return r.continue() })
  await page.goto('/')
  await page.getByRole('button', { name: /비교 화면에서 묻기 · 입사 첫해/ }).click()
  await expect(page.locator('.card')).toHaveCount(5)
  await page.getByRole('button', { name: '문서', exact: true }).click()
  await page.getByRole('button', { name: '비교', exact: true }).click()
  await expect(page.locator('#q')).toHaveValue('')
  await expect(page.locator('.card')).toHaveCount(0)
  expect(asks).toBe(1)
})

test('비교: 5단계 답변, 확장된 검색어, 근거 열기', async ({ page }) => {
  await page.goto('/#compare')
  await page.locator('#q').fill('월차는 며칠이에요?')
  await page.getByRole('button', { name: '물어보기' }).click()
  await expect(page.locator('.card')).toHaveCount(5)
  const names = await page.locator('.card h3').allTextContents()
  expect(names).toEqual(['LLM만', '기본 RAG', '구조 청킹', '질의 확장', '근거 기반 답변'])
  await expect(page.locator('.card[data-stage="3"] .queries')).toContainText('연차')
  await expect(page.locator('.card[data-stage="0"] .sources')).toHaveCount(0)
  await page.locator('.card[data-stage="4"]').getByRole('button', { name: /붙인 근거/ }).click()
  await expect(page.locator('.card[data-stage="4"] .sources li').first()).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/compare.png`, fullPage: true })
})

test('비교: 빈 질문은 보낼 수 없다', async ({ page }) => {
  await page.goto('/#compare')
  await expect(page.getByRole('button', { name: '물어보기' })).toBeDisabled()
})

test('비교: 서버가 500 글자만 돌려줘도 친절한 안내가 나온다', async ({ page }) => {
  await page.route('**/api/ask', (r) => r.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }))
  await page.goto('/#compare')
  await page.locator('#q').fill('테스트 질문')
  await page.getByRole('button', { name: '물어보기' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('백엔드')
  await expect(alert).not.toContainText('Internal Server Error')
})

test('백엔드가 꺼지면 상단에 안내 배너가 뜬다', async ({ page }) => {
  await page.route('**/api/health', (r) => r.abort())
  await page.goto('/')
  await expect(page.getByRole('alert').first()).toContainText('서버에 연결할 수 없습니다')
})

test('평가: 단계별 표, 가짜 LLM 경고, 질문별 보기', async ({ page }) => {
  await page.goto('/#eval')
  await expect(page.locator('.banner.warn').first()).toContainText('가짜 LLM')
  await expect(page.locator('table.metrics').first().locator('tbody tr')).toHaveCount(5)
  await expect(page.locator('table.metrics').first()).toContainText('정답률')
  await expect(page.getByRole('heading', { name: /질문 유형별/ })).toBeVisible()
  await page.getByRole('button', { name: /^0 LLM만$/ }).click()
  await expect(page.getByRole('heading', { name: /단계 0 LLM만/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /고쳐진 것/ })).toHaveCount(0)
  await page.getByRole('button', { name: /^4 근거 기반 답변$/ }).click()
  await page.getByRole('button', { name: '전부' }).click()
  await expect(page.locator('.qlist li')).toHaveCount(51)
  await page.locator('.qlist summary').first().click()
  await expect(page.locator('.qlist details[open] .answer')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/eval.png`, fullPage: true })
})

test('문서: 14개와 폐기 문서 표시, 내용 보기', async ({ page }) => {
  await page.goto('/#docs')
  await expect(page.locator('.doc')).toHaveCount(14)
  await expect(page.locator('.doc .tag')).toHaveCount(1)
  await page.locator('.doc').first().click()
  await expect(page.locator('.docview pre')).toContainText('근무')
})

test('평가 결과가 없으면 실행 방법을 안내한다', async ({ page }) => {
  await page.route('**/api/eval/latest', (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'x' }) }))
  await page.goto('/#eval')
  await expect(page.getByRole('heading', { name: '아직 평가 결과가 없습니다' })).toBeVisible()
  await expect(page.locator('pre')).toContainText('./scripts/eval.sh')
})

for (const scheme of ['light', 'dark'] as const) {
  test(`화면 모양(${scheme}): 모든 탭, 가로 스크롤 없음(모바일 폭)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 390, height: 844 })
    for (const tab of ['learn', 'compare', 'eval', 'docs']) {
      await page.goto(`/#${tab}`)
      if (tab === 'compare') { await page.locator('#q').fill('복지포인트는 얼마인가요?'); await page.getByRole('button', { name: '물어보기' }).click(); await expect(page.locator('.card')).toHaveCount(5) }
      if (tab === 'eval') await expect(page.locator('table.metrics').first()).toBeVisible()
      if (tab === 'docs') await expect(page.locator('.doc').first()).toBeVisible()
      if (tab === 'learn') await expect(page.locator('.learn article h2')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, `${tab} 가로 스크롤`).toBeLessThanOrEqual(0)
      await page.screenshot({ path: `${SHOTS}/${tab}-${scheme}-mobile.png`, fullPage: true })
    }
  })
}
