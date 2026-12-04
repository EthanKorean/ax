import { expect, test } from '@playwright/test'

const SHOTS = 'test-results/screens'

test('학습: 레슨 경로와 이동, 직접 해 보기 → 비교 화면', async ({ page }) => {
  await page.goto('/#learn')
  await expect(page.getByRole('heading', { name: /기본 개념/ })).toBeVisible() // 첫 레슨은 기본 개념
  const steps = page.locator('.path .step')
  await expect(steps).toHaveCount(7)
  await expect(page.locator('.sec h3').first()).toContainText('무엇을 만드나요')
  await page.getByRole('button', { name: '다음 레슨 →' }).click()
  await expect(page.getByRole('heading', { name: /그냥 물어보면/ })).toBeVisible()
  await page.getByRole('button', { name: '다음 레슨 →' }).click()
  await expect(page.getByRole('heading', { name: /기본 RAG/ })).toBeVisible()
  await page.getByRole('button', { name: '← 이전' }).click()
  await expect(page.getByRole('heading', { name: /그냥 물어보면/ })).toBeVisible()
  // 직접 해 보기: 레슨 안에서 바로 묻는다(0단계는 한 단계만)
  await page.getByRole('button', { name: /입사 첫해에는 연차가 며칠/ }).click()
  await expect(page.locator('.tryit .sc-answer')).toHaveCount(1)
  await expect(page.locator('.tryit .verdict')).toHaveCount(1)
  await page.getByRole('button', { name: /5단계 모두 비교해 보기/ }).click()
  await expect(page).toHaveURL(/#compare/)
  await expect(page.locator('.card')).toHaveCount(5)
  await expect(page.locator('#q')).toHaveValue(/입사 첫해/)
})

test('학습에서 보낸 질문은 비교 탭에 다시 들어가도 또 묻지 않는다', async ({ page }) => {
  let asks = 0
  await page.route('**/api/ask', (r) => {
    asks++
    return r.continue()
  })
  await page.goto('/#learn')
  await page.locator('.path .step').filter({ hasText: '기본 LLM 사용' }).click()
  await page.getByRole('button', { name: /입사 첫해에는 연차가 며칠/ }).click()
  await expect(page.locator('.tryit .sc-answer')).toHaveCount(1)
  expect(asks).toBe(1) // 레슨 안에서 한 번
  await page.getByRole('button', { name: /5단계 모두 비교해 보기/ }).click()
  await expect(page.locator('.card')).toHaveCount(5)
  expect(asks).toBe(2) // 비교 화면으로 넘기면 5단계를 한 번 더
  await page.getByRole('button', { name: '문서', exact: true }).click()
  await page.getByRole('button', { name: '비교', exact: true }).click()
  await expect(page.locator('#q')).toHaveValue('')
  await expect(page.locator('.card')).toHaveCount(0)
  expect(asks).toBe(2) // 돌아와도 다시 묻지 않는다
})

test('직접 해 보기: 레슨 단계와 바로 앞 단계 두 개만 보여 준다', async ({ page }) => {
  await page.goto('/#learn')
  await page
    .getByRole('button', { name: /기본 RAG/ })
    .first()
    .click()
  await page.getByRole('button', { name: /재택근무는 일주일에 며칠/ }).click()
  const stages = page.locator('.tryit .sc-answer .pill')
  await expect(stages).toHaveText(['단계 0', '단계 1'])
})

test('비교: 5단계 답변, 확장된 검색어, 근거 열기', async ({ page }) => {
  await page.goto('/#compare')
  await page.locator('#q').fill('월차는 며칠이에요?')
  await page.getByRole('button', { name: '물어보기' }).click()
  await expect(page.locator('.card')).toHaveCount(5)
  const names = await page.locator('.card h3').allTextContents()
  expect(names).toEqual(['기본 LLM 사용', '기본 RAG', '구조 청킹', '질의 확장', '근거 기반 답변'])
  await expect(page.locator('.card[data-stage="3"] .queries')).toContainText('연차')
  await expect(page.locator('.card[data-stage="0"] .sources')).toHaveCount(0)
  await page
    .locator('.card[data-stage="4"]')
    .getByRole('button', { name: /붙인 근거/ })
    .click()
  await expect(page.locator('.card[data-stage="4"] .sources li').first()).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/compare.png`, fullPage: true })
})

test('비교: 빈 질문은 보낼 수 없다', async ({ page }) => {
  await page.goto('/#compare')
  await expect(page.getByRole('button', { name: '물어보기' })).toBeDisabled()
})

test('비교: 서버가 500 글자만 돌려줘도 친절한 안내가 나온다', async ({ page }) => {
  await page.route('**/api/ask', (r) =>
    r.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }),
  )
  await page.goto('/#compare')
  await page.locator('#q').fill('테스트 질문')
  await page.getByRole('button', { name: '물어보기' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('백엔드')
  await expect(alert).not.toContainText('Internal Server Error')
})

test('백엔드가 꺼지면 상단에 안내 배너가 뜬다', async ({ page }) => {
  await page.routeWebSocket('**/ws/status', (ws) => ws.close()) // 웹소켓이 끊기면 HTTP 로 확인하고
  await page.route('**/api/health', (r) => r.abort()) // 그것도 안 되면 배너를 띄운다
  await page.goto('/#learn')
  await expect(page.getByRole('alert').first()).toContainText('서버에 연결할 수 없습니다')
})

test('평가: 단계별 표, 가짜 LLM 경고, 질문별 보기', async ({ page }) => {
  await page.goto('/#eval')
  await expect(page.locator('.banner.warn').first()).toContainText('가짜 AI')
  await expect(page.locator('table.metrics').first().locator('tbody tr')).toHaveCount(5)
  await expect(page.locator('table.metrics').first()).toContainText('정답률')
  await expect(page.getByRole('heading', { name: /질문 유형별/ })).toBeVisible()
  await page.getByRole('button', { name: /^0 기본 LLM 사용$/ }).click()
  await expect(page.getByRole('heading', { name: /단계 0 기본 LLM 사용/ })).toBeVisible()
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
  await expect(page.locator('.doc').first()).toHaveClass(/\bon\b/) // 첫 문서는 자동으로 펼쳐진다
  await page.locator('.doc').nth(1).click() // 직접 고르면 그 문서로 바뀐다
  await expect(page.locator('.doc').nth(1)).toHaveClass(/\bon\b/)
  await expect(page.locator('.doc').first()).not.toHaveClass(/\bon\b/)
  await expect(page.locator('.docview pre')).not.toBeEmpty()
})

test('평가 결과가 없으면 무엇을 평가하는지 설명하고 실행 버튼을 보여 준다', async ({ page }) => {
  await page.route('**/api/eval/latest', (r) =>
    r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'x' }) }),
  )
  await page.goto('/#eval')
  await expect(page.getByRole('heading', { name: '아직 평가 결과가 없습니다' })).toBeVisible()
  await expect(page.locator('.evalintro')).toContainText('5단계 모두에 똑같이 물어보고')
  await expect(page.getByRole('button', { name: '평가 실행' })).toBeEnabled()
})

const FAKE_HEALTH = {
  status: 'ok',
  company: '이든Kr',
  llm: { mode: 'fake', model: 'fake', effort: null },
  documents: 14,
  questions: 51,
  stages: 5,
  gate_min_score: 2,
}

test('평가: 화면에서 실행하면 서버가 밀어 주는 진행률이 보이고 끝나면 결과 표가 나타난다', async ({ page }) => {
  let evalState: Record<string, unknown> = { state: 'idle', done: 0, total: 0, message: '', mode: null }
  let finished = false
  await page.routeWebSocket('**/ws/status', (ws) => {
    const t = setInterval(() => ws.send(JSON.stringify({ health: FAKE_HEALTH, eval: evalState })), 150)
    ws.onClose(() => clearInterval(t))
  })
  await page.route('**/api/eval/latest**', (r) =>
    finished
      ? r.continue()
      : r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'x' }) }),
  )
  await page.route('**/api/eval/start', (r) => {
    evalState = { state: 'running', done: 10, total: 255, message: '', mode: 'fake' }
    setTimeout(() => {
      evalState = { state: 'done', done: 255, total: 255, message: '', mode: 'fake' }
      finished = true
    }, 1200)
    return r.fulfill({ json: evalState })
  })
  await page.goto('/#eval')
  await page.getByRole('button', { name: '평가 실행' }).click()
  await expect(page.getByRole('progressbar', { name: '평가 진행률' })).toBeVisible()
  await expect(page.locator('table.metrics').first()).toBeVisible({ timeout: 8000 })
})

test('웹소켓: 서버가 밀어 주는 모델 정보가 헤더에 바로 반영된다', async ({ page }) => {
  const gemini = { ...FAKE_HEALTH, llm: { mode: 'gemini', model: 'gemini-3.5-flash-lite', effort: null } }
  await page.routeWebSocket('**/ws/status', (ws) => {
    const t = setInterval(
      () =>
        ws.send(
          JSON.stringify({ health: gemini, eval: { state: 'idle', done: 0, total: 0, message: '', mode: null } }),
        ),
      150,
    )
    ws.onClose(() => clearInterval(t))
  })
  await page.goto('/#learn')
  await expect(page.getByRole('button', { name: /모델:/ })).toContainText('gemini-3.5-flash-lite')
})

for (const scheme of ['light', 'dark'] as const) {
  test(`화면 모양(${scheme}): 모든 탭, 가로 스크롤 없음(모바일 폭)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.setViewportSize({ width: 390, height: 844 })
    for (const tab of ['home', 'learn', 'scenario', 'compare', 'eval', 'docs']) {
      await page.goto(`/#${tab}`)
      if (tab === 'compare') {
        await page.locator('#q').fill('복지포인트는 얼마인가요?')
        await page.getByRole('button', { name: '물어보기' }).click()
        await expect(page.locator('.card')).toHaveCount(5)
      }
      if (tab === 'eval') await expect(page.locator('table.metrics').first()).toBeVisible()
      if (tab === 'docs') await expect(page.locator('.doc').first()).toBeVisible()
      if (tab === 'learn') await expect(page.locator('.learn article h2')).toBeVisible()
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, `${tab} 가로 스크롤`).toBeLessThanOrEqual(0)
      await page.screenshot({ path: `${SHOTS}/${tab}-${scheme}-mobile.png`, fullPage: true })
    }
  })
}

test('LLM 설정: 키 없이 Gemini 를 고르면 오류, 키는 입력칸에 가려지고 적용 뒤 비워진다', async ({ page }) => {
  await page.goto('/#learn')
  await page.getByRole('button', { name: /모델:/ }).click()
  const panel = page.getByRole('dialog', { name: 'LLM 설정' })
  await expect(panel.getByRole('radio', { name: '가짜 LLM' })).toHaveAttribute('aria-checked', 'true')
  await panel.getByRole('radio', { name: 'Gemini' }).click()
  await expect(panel.locator('select')).toHaveValue('gemini-3.5-flash-lite')
  await expect(panel.getByLabel('API 키')).toHaveAttribute('type', 'password')
  // 키 없이 적용 → 서버가 거부하고 화면에 이유가 보인다(설정은 그대로)
  await panel.getByRole('button', { name: '적용' }).click()
  await expect(panel.getByRole('alert')).toContainText('API 키를 입력하세요')
  await expect(page.getByRole('button', { name: /모델:/ })).toContainText('가짜 LLM')
  // 형식이 틀린 키도 거부
  await panel.getByLabel('API 키').fill('짧음')
  await panel.getByRole('button', { name: '적용' }).click()
  await expect(panel.getByRole('alert')).toContainText('형식') // 서버가 복호화해야 나오는 오류
  // 암호화할 수 없을 만큼 긴 값도 같은 안내
  await panel.getByLabel('API 키').fill('x'.repeat(400))
  await panel.getByRole('button', { name: '적용' }).click()
  await expect(panel.getByRole('alert')).toContainText('형식')
})

test('LLM 설정: 적용하면 패널이 닫히고 키 입력칸은 비워진다(서버 응답은 가짜로 대체)', async ({ page }) => {
  let sent: Record<string, string> | null = null
  const options = {
    current: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
    providers: [
      {
        id: 'gemini',
        name: 'Gemini',
        note: 'n',
        models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
        needs_key: true,
        has_key: true,
        key_url: null,
      },
      { id: 'fake', name: '가짜 LLM', note: 'n', models: ['fake'], needs_key: false, has_key: false, key_url: null },
    ],
  }
  await page.route('**/api/llm', (r) => {
    if (r.request().method() === 'POST') sent = r.request().postDataJSON()
    return r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...options, saved: true }),
    })
  })
  await page.goto('/#learn')
  await page.getByRole('button', { name: /모델:/ }).click()
  const panel = page.getByRole('dialog', { name: 'LLM 설정' })
  await panel.locator('select').selectOption('gemini-3.5-flash-lite')
  await panel.getByLabel('API 키').fill('AIza-test-key-12345')
  await panel.getByRole('button', { name: '적용' }).click()
  await expect(panel).toHaveCount(0)
  expect(sent).toEqual({
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    api_key_enc: expect.stringMatching(/^[A-Za-z0-9+/]{512}$/), // RSA-3072 암호문
    save: true,
  })
  expect(JSON.stringify(sent)).not.toContain('AIza-test-key-12345')
  await page.getByRole('button', { name: /모델:/ }).click()
  await expect(page.getByLabel('API 키')).toHaveValue('') // 다시 열어도 키가 남아 있지 않다
  await expect(page.getByLabel('API 키')).toHaveAttribute('placeholder', /이미 있음/)
  // 적다가 닫으면, 다시 열었을 때(제공자를 누르지 않아도) 지워져 있다
  await page.getByLabel('API 키').fill('typed-but-not-applied')
  await panel.getByRole('button', { name: '닫기' }).click()
  await page.getByRole('button', { name: /모델:/ }).click()
  await expect(page.getByLabel('API 키')).toHaveValue('')
})

test('LLM 설정 패널: 모바일 폭에서도 화면 밖으로 나가지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/#learn')
  await page.getByRole('button', { name: /모델:/ }).click()
  const box = await page.getByRole('dialog', { name: 'LLM 설정' }).boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(375)
  await page.screenshot({ path: `${SHOTS}/llm-panel-mobile.png` })
})

test('LLM 설정: 초기화는 확인을 받고 처음 상태로 되돌린다', async ({ page }) => {
  let resets = 0
  await page.route('**/api/llm/reset', (r) => {
    resets++
    return r.continue()
  })
  page.once('dialog', (d) => d.dismiss()) // 취소하면 아무 일도 없다
  await page.goto('/#learn')
  await page.getByRole('button', { name: /모델:/ }).click()
  const panel = page.getByRole('dialog', { name: 'LLM 설정' })
  await panel.getByRole('button', { name: '초기화' }).click()
  expect(resets).toBe(0)
  page.once('dialog', (d) => d.accept())
  await panel.getByRole('button', { name: '초기화' }).click()
  await expect.poll(() => resets).toBe(1)
  await expect(page.getByRole('button', { name: /모델:/ })).toContainText('가짜 LLM')
})

test('시나리오: 장면을 고르고 물어보면 단계별 답에 정답 판정과 정답 설명이 붙는다', async ({ page }) => {
  await page.goto('/#scenario')
  await expect(page.getByRole('heading', { name: /신입 민준의 첫 주/ })).toBeVisible()
  await expect(page.locator('.sc-steps .chip')).toHaveCount(4)
  await expect(page.locator('.bubble.me')).toContainText('입사 첫해에는 연차가 며칠')
  await page.getByRole('button', { name: /챗봇에게 물어보기/ }).click()
  await expect(page.locator('.sc-answer')).toHaveCount(2)
  await expect(page.locator('.sc-answer .verdict')).toHaveCount(2)
  await expect(page.locator('.sc-expected')).toContainText('12일')
  await page.screenshot({ path: `${SHOTS}/scenario.png`, fullPage: true })
  await page.setViewportSize({ width: 390, height: 800 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: `${SHOTS}/scenario-dark-mobile.png`, fullPage: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.setViewportSize({ width: 1280, height: 800 })
  // 다음 장면: 질문 버튼이 보이고 앞 장면은 ✓
  await page.getByRole('button', { name: '다음 장면 →' }).click()
  await expect(page.getByRole('button', { name: /챗봇에게 물어보기/ })).toBeVisible()
  await expect(page.locator('.sc-steps .chip').first()).toContainText('✓')
})

test("시나리오: 규정에 없는 질문은 '없다고 답함'이 정답이고 5단계 비교로 이어진다", async ({ page }) => {
  await page.goto('/#scenario')
  await page.getByRole('button', { name: /사내 어린이집/ }).click()
  await page.getByRole('button', { name: /챗봇에게 물어보기/ }).click()
  await expect(page.locator('.sc-expected')).toContainText('확인되지 않는다')
  await page.getByRole('button', { name: '5단계 모두 비교해 보기' }).click()
  await expect(page).toHaveURL(/#compare/)
  await expect(page.locator('.card')).toHaveCount(5)
})

test('LLM 설정: 암호화 저장에 실패하면 패널을 닫지 않고 알려 준다', async ({ page }) => {
  const options = {
    current: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
    providers: [
      {
        id: 'gemini',
        name: 'Gemini',
        note: 'n',
        models: ['gemini-3.5-flash-lite'],
        needs_key: true,
        has_key: true,
        key_url: null,
      },
    ],
  }
  await page.route('**/api/llm', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...options, saved: false }) }),
  )
  await page.goto('/#learn')
  await page.getByRole('button', { name: /모델:/ }).click()
  const panel = page.getByRole('dialog', { name: 'LLM 설정' })
  await panel.getByLabel('API 키').fill('AIza-test-key-12345')
  await panel.getByRole('button', { name: '적용' }).click()
  await expect(panel.getByRole('alert')).toContainText('저장')
})

test('용어 풀이: 레슨 본문의 어려운 말에 밑줄이 있고 올리면 설명이 뜬다', async ({ page }) => {
  await page.goto('/#learn')
  const term = page.locator('abbr.term').first()
  await expect(term).toBeVisible()
  await term.hover()
  await expect(term.locator('.term-name')).toBeVisible()
  await expect(term.locator('.term-def')).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/glossary-hover.png` })
  await page.locator('.glossary summary').click()
  await expect(page.locator('.glossary dt').first()).toBeVisible()
})

test('용어 사전은 자기 영역에서 따로 스크롤되고 단계 목록과 겹치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 })
  await page.goto('/#learn')
  await page.locator('.path .step').filter({ hasText: '근거 기반' }).click() // 본문이 긴 레슨
  await page.locator('.glossary summary').click()
  const dl = page.locator('.glossary dl')
  const scrollable = await dl.evaluate(
    (el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto',
  )
  expect(scrollable).toBe(true) // 용어가 많아도 사전 영역 안에서만 스크롤된다
  await page.mouse.move(800, 400) // 사전이 아닌 본문 위에서
  await page.mouse.wheel(0, 500) // 본문을 스크롤해도 사이드바는 화면 안에 머문다
  await page.waitForFunction(() => window.scrollY > 200)
  const aside = await page.locator('.learn aside').boundingBox()
  expect(aside!.y).toBeGreaterThanOrEqual(0)
  expect(aside!.y + aside!.height).toBeLessThanOrEqual(700)
  const path = await page.locator('.path').boundingBox()
  const first = await page.locator('.glossary dt').first().boundingBox()
  expect(first!.y).toBeGreaterThanOrEqual(path!.y + path!.height - 1)
  await page.locator('.glossary dt').last().scrollIntoViewIfNeeded()
  await expect(page.locator('.glossary dt').last()).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/glossary-open.png` })
})

test('홈: 첫 화면은 목적과 적합한 사람을 알려 주고, ax 를 누르면 언제든 다시 나온다', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /사내 규정 챗봇, 한 단계씩 고쳐 보며 배워요/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: '무엇을 하나요?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '이런 분께 추천해요' })).toBeVisible()
  // 'ax'(홈)는 탭 묶음의 첫 버튼이다
  await expect(page.locator('nav .tab').first()).toHaveText('ax')
  await expect(page.locator('nav .tab').first()).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: '학습 시작하기' }).click()
  await expect(page).toHaveURL(/#learn/)
  await page.getByRole('button', { name: '홈으로(ax 소개)' }).click()
  await expect(page.getByRole('heading', { name: '무엇을 하나요?' })).toBeVisible()
  await page.screenshot({ path: `${SHOTS}/home.png`, fullPage: true })
})

test('홈: 숫자 칩을 누르면 단계·규정 문서·질문의 내용이 팝업으로 뜬다', async ({ page }) => {
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  // 단계: 이름과 설명이 5개
  await page.getByRole('button', { name: /5단계 자세히 보기/ }).click()
  await expect(dialog.getByRole('heading', { name: '5단계' })).toBeVisible()
  await expect(dialog.locator('.fact-list li')).toHaveCount(5)
  await expect(dialog).toContainText('기본 LLM 사용')
  await page.screenshot({ path: `${SHOTS}/home-popup.png` })
  // Esc 로 닫힌다
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  // 규정 문서: 14개, 폐기 표시가 있다
  await page.getByRole('button', { name: /규정 문서 자세히 보기/ }).click()
  await expect(dialog.locator('.fact-list li')).toHaveCount(14)
  await expect(dialog.locator('.tag', { hasText: '폐기' }).first()).toBeVisible()
  // 바깥 영역을 누르면 닫힌다
  await page.mouse.click(5, 5)
  await expect(dialog).toHaveCount(0)
  // 질문: 유형별 개수. 평가 탭으로 이동할 수 있다
  await page.getByRole('button', { name: /평가 질문 자세히 보기/ }).click()
  await expect(dialog).toContainText('규정에 없음')
  await dialog.getByRole('button', { name: /평가 탭에서/ }).click()
  await expect(page).toHaveURL(/#eval/)
  await expect(dialog).toHaveCount(0)
})

test('헤더 맨 위에 GitHub 링크가 있다', async ({ page }) => {
  await page.goto('/')
  const link = page.getByRole('link', { name: 'GitHub 저장소 열기' })
  await expect(link).toBeVisible()
  await expect(link).toHaveAttribute('href', /github\.com\/EthanKorean\/ax/)
  await expect(link).toHaveAttribute('target', '_blank')
})

test('용어 설명은 좁은 화면에서도 화면 밖으로 나가지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#learn')
  // 회사 이름·단계 카드가 늦게 오면 용어가 다시 그려지므로 먼저 기다린다
  await expect(page.locator('article .company').first()).toBeVisible()
  await expect(page.locator('.stagecards .lcard').first()).toBeVisible()
  const terms = page.locator('.term')
  await expect(terms.first()).toBeVisible()
  const count = await terms.count()
  for (let i = 0; i < count; i++) {
    await terms.nth(i).focus()
    const box = await terms.nth(i).locator('.term-tip').boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(360)
  }
})

test('카드 안의 용어 설명은 옆 카드에 가리지 않는다', async ({ page }) => {
  await page.goto('/#learn')
  await page.locator('.path .step').last().click() // 카드에 용어가 있는 정리 레슨
  const terms = page.locator('.lcard .term')
  await expect(terms.first()).toBeVisible()
  const count = await terms.count()
  for (let i = 0; i < count; i++) {
    await page.mouse.move(0, 0) // 앞 설명을 닫는다
    await terms.nth(i).evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' })) // 설명이 화면 안에 오게
    await terms.nth(i).hover()
    await expect
      .poll(() =>
        terms.nth(i).evaluate((el) => {
          const tip = el.querySelector('.term-tip')!
          const b = tip.getBoundingClientRect()
          return [b.left + 8, b.right - 8].every((x) => tip.contains(document.elementFromPoint(x, b.bottom - 8)))
        }),
      )
      .toBe(true)
  }
})
