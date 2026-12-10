import { expect, mock, test } from 'claude-code/testing'

import { czas, klucz, kontekstProcent, liczba, mierniki, opis, pierscien, podsumuj, tempo, znakKolka } from './liczenie'
import type { Projekt } from './liczenie'

const NARZEDZIE = 'mcp__postep__melduj'
const MIN = 60_000
const Z_KLAWIATURY = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 140 } } as const

const PASEK = {
  plugin: 'postep',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 4,
    bodyColumns: 140,
    scroll: { offset: 0, bodyRows: 4 },
    view: {},
  },
} as const

test('przerwa bez postępu nie liczy się jako praca', () => {
  // 0 → 30 w 30 min, potem noc (10 h) bez postępu – meldunek na wznowienie –
  // i 30 → 60 w kolejne 30 min: 60 jednostek w 60 min pracy.
  const h = [
    { t: 0, z: 0 },
    { t: 30 * MIN, z: 30 },
    { t: 30 * MIN + 600 * MIN, z: 30 },
    { t: 30 * MIN + 600 * MIN + 30 * MIN, z: 60 },
  ]
  expect(Math.round(tempo(h) ?? 0)).toBe(60)
})

test('długi odstęp z postępem liczy się najwyżej jako 90 min pracy', () => {
  // 30 jednostek przybyło w odstępie 10 h, bez meldunków po drodze: 30 w 90 min.
  expect(Math.round(tempo([{ t: 0, z: 0 }, { t: 600 * MIN, z: 30 }]) ?? 0)).toBe(20)
  // Krótki odstęp bez postępu liczy się w całości: 30 jednostek w 30 + 30 min.
  expect(Math.round(tempo([{ t: 0, z: 0 }, { t: 30 * MIN, z: 0 }, { t: 60 * MIN, z: 30 }]) ?? 0)).toBe(30)
  expect(tempo([{ t: 0, z: 5 }])).toBe(undefined)
  expect(tempo([{ t: 0, z: 5 }, { t: 30 * MIN, z: 3 }])).toBe(undefined)
})

test('szacunek i opis wiersza', () => {
  const p: Projekt = {
    projekt: 'umowa najmu',
    etap: 'przekład',
    jednostka: 'segmenty',
    zrobione: 100,
    wszystkie: 400,
    historia: [
      { t: 0, z: 0 },
      { t: 60 * MIN, z: 100 },
    ],
    utworzono: 0,
    aktualizacja: 60 * MIN,
  }
  const w = podsumuj(klucz(p.projekt, p.etap), p)
  expect(w.procent).toBe(25)
  expect(w.zostaloMin).toBe(180)
  expect(opis(w)).toBe('segmenty: 100\u00a0/\u00a0400 · zostało ok. 3 h pracy')
  expect(liczba(2273)).toBe('2273')
  expect(liczba(12345)).toBe('12\u00a0345')
  expect(liczba(2.5)).toBe('2,5')
  expect(czas(25)).toBe('ok. 25 min')
  expect(czas(130)).toBe('ok. 2 h 10 min')
  expect(czas(1900)).toBe('ok. 32 h')
  // 399 z 400 to jeszcze nie 100%.
  expect(podsumuj('x', { ...p, zrobione: 399 }).procent).toBe(99)
})

test('meldunki rysują pasek z procentem i szacunkiem, na każdej powierzchni', async ($, on) => {
  const zegar = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  on('command.register', () => ({ value: { command: 'postep' } }))
  on('tool.register', () => ({ value: { tool: NARZEDZIE } }) as never)
  on('session.cwd', () => ({ value: 'C:/Projekty/umowa' }))
  on('session.id', () => ({ value: 'S1' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: 'C:/Projekty/umowa', surface: 'desktop', isInteractive: true })

  const pierwszy = await $.tool.run({
    tool_use_id: 'toolu_1',
    tool: NARZEDZIE,
    projekt: 'umowa najmu EN-PL',
    etap: 'przekład',
    jednostka: 'segmenty',
    zrobione: 0,
    wszystkie: 200,
  })
  expect(pierwszy.deny).toBe(undefined)
  // Wynik narzędzia MCP musi być tekstem; obiekt silnik odrzuca.
  expect(typeof pierwszy.result).toBe('string')

  await zegar.advance(30 * MIN)
  const drugi = await $.tool.run({
    tool_use_id: 'toolu_2',
    tool: NARZEDZIE,
    projekt: 'umowa  najmu EN-PL',
    etap: 'Przekład',
    jednostka: 'segmenty',
    zrobione: 50,
    wszystkie: 200,
  })
  expect(JSON.stringify(drugi.content)).toContain('25%')
  expect(JSON.stringify(drugi.content)).toContain('zostało ok. 1 h 30 min pracy')

  // Inne odstępy i wielkość liter to ten sam projekt: jeden wiersz, nazwa z ostatniego meldunku.
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PASEK, surface })
    // Nazwa po lewej, wyraźny procent po prawej, pod nimi wykres i jedna linia szczegółów.
    expect((await ui.find({ type: 'Text', text: /^25%$/ }))?.props.weight).toBe('bold')
    expect((await ui.find({ type: 'Text', text: /umowa najmu/ }))?.text).toBe('umowa najmu EN-PL · Przekład')
    expect((await ui.find({ type: 'Text', text: /zostało/ }))?.text).toBe(
      'segmenty: 50\u00a0/\u00a0200 · zostało ok. 1 h 30 min pracy',
    )
    const wypelnienie = (await ui.findAll({ type: 'Box' })).find(b => b.props.width === '25%')
    expect(wypelnienie?.props.backgroundColor).toBe('suggestion')
    await ui.unmount()
  }
  const lista = await $.command.run({ command: 'postep', args: '', ...Z_KLAWIATURY })
  expect(JSON.stringify(lista).match(/umowa najmu/g)?.length).toBe(1)
})

test('błędne liczby nie trafiają do paska', async ($, on) => {
  mock.clock(on)
  mock.store(on)
  on('session.cwd', () => ({ value: '/' }))
  on('session.id', () => ({ value: 'S1' }))

  const wynik = await $.tool.run({ tool_use_id: 'toolu_9', tool: NARZEDZIE, projekt: 'opinia', jednostka: 'pytania', zrobione: 12, wszystkie: 10 })
  expect(wynik.deny).toContain('przekracza')

  const ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /opinia/ })).toBe(undefined)
  await ui.unmount()
})

test('pasek pokazuje jeden plik: ostatni meldowany w tej sesji, nie pliki innych sesji', async ($, on) => {
  const zegar = mock.clock(on, { now: 5 * 60 * MIN })
  const projekt = (nazwa: string, sesja: string, aktualizacja: number) => ({
    projekt: nazwa,
    etap: 'przekład',
    jednostka: 'segmenty',
    zrobione: 30,
    wszystkie: 120,
    historia: [
      { t: 0, z: 0 },
      { t: 60 * MIN, z: 30 },
    ],
    sesja,
    utworzono: 0,
    aktualizacja,
  })
  // Ten sam folder, dwie sesje: S1 (ta, wznowiona) i S2 (inna).
  mock.store(on, {
    projekty: {
      'umowa · przekład': projekt('umowa', 'S1', 60 * MIN),
      'opinia · przekład': projekt('opinia', 'S2', 70 * MIN),
    },
  })
  on('command.register', () => ({ value: { command: 'postep' } }))
  on('tool.register', () => ({ value: { tool: NARZEDZIE } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'S1' }))
  on('session.cwd', () => ({ value: 'C:/x' }))

  await $.session.start({ cwd: 'C:/x', surface: 'desktop', isInteractive: true })

  let ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^umowa · przekład$/ }))?.text).toBe('umowa · przekład')
  expect(await ui.find({ type: 'Text', text: /opinia/ })).toBe(undefined)
  await ui.unmount()

  // Nowy etap tej samej sesji zastępuje poprzedni w pasku: zawsze jeden wiersz pliku.
  await zegar.advance(MIN)
  await $.tool.run({ tool_use_id: 'toolu_7', tool: NARZEDZIE, projekt: 'umowa', etap: 'weryfikacja', jednostka: 'segmenty', zrobione: 0, wszystkie: 120 })
  ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^umowa · weryfikacja$/ }))?.text).toBe('umowa · weryfikacja')
  expect(await ui.find({ type: 'Text', text: /^umowa · przekład$/ })).toBe(undefined)
  await ui.unmount()
})

const POCZATEK = (on: Parameters<typeof mock.env>[0]) => {
  on('command.register', () => ({ value: { command: 'postep' } }))
  on('tool.register', () => ({ value: { tool: NARZEDZIE } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'S1' }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  mock.env(on, {})
}

test('dolny wiersz: kółka kontekstu, limitu 5 h i limitu 7 dni, także bez projektów', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-12-10T12:00:00Z') })
  mock.store(on)
  POCZATEK(on)
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 460_000, window: 1_000_000, percent: 46 },
      // Bez okna 5 h: wskaźnik zostaje i mówi, że nie ma odczytu.
      rateLimits: [{ kind: 'seven_day', percentUsed: 44.4, resetsAt: '2026-12-13T12:00:00Z' }],
    },
  }))

  await $.session.start({ cwd: 'C:/x', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  const kolka = await ui.findAll({ type: 'Svg' })
  // Profil bez okna 5 h nie ma jego kółka.
  expect(kolka.map(k => k.props.alt)).toEqual(['kontekst: 46%', 'limit 7 dni: 44%'])
  expect(String(kolka[0]?.props.source)).toContain('stroke-dasharray')
  expect((await ui.find({ type: 'Text', text: /^44%$/ }))?.text).toBe('44%')
  expect((await ui.find({ type: 'Text', text: /reset za 3 dni/ }))?.text).toBe('· reset za 3 dni')
  await ui.unmount()

  // Terminal nie rysuje SVG: kółko to znak.
  const term = await $.ui.mount({ ...PASEK, surface: 'terminal' })
  expect(await term.find({ type: 'Svg' })).toBe(undefined)
  expect((await term.find({ type: 'Text', text: /^◑$/ }))?.text).toBe('◑')
  await term.unmount()
})

test('pasek zamontowany przed startem sesji rysuje kółka i plik, gdy dane przyjdą', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-12-10T12:00:00Z') })
  mock.store(on)
  POCZATEK(on)
  on('session.cwd', () => ({ value: 'C:/x' }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 460_000, window: 1_000_000, percent: 46 },
      rateLimits: [{ kind: 'seven_day', percentUsed: 44.4, resetsAt: '2026-12-13T12:00:00Z' }],
    },
  }))

  // Prawdziwa kolejność: aplikacja pyta o pasek, zanim start sesji zapisze dane.
  const ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  await $.session.start({ cwd: 'C:/x', surface: 'desktop', isInteractive: true })
  expect((await ui.findAll({ type: 'Svg' })).map(k => k.props.alt)).toEqual([
    'kontekst: 46%',
    'limit 7 dni: 44%',
  ])

  await $.tool.run({ tool_use_id: 'toolu_5', tool: NARZEDZIE, projekt: 'opinia', jednostka: 'pytania', zrobione: 3, wszystkie: 10 })
  expect((await ui.find({ type: 'Text', text: /^30%$/ }))?.text).toBe('30%')
  await ui.unmount()
})

test('postęp z ułamkiem procentu rysuje się na desktopie: szerokość wykresu w całych procentach', async ($, on) => {
  mock.clock(on, { now: 10 * 60 * MIN })
  mock.store(on, {
    projekty: {
      'akta · przekład': {
        projekt: 'akta',
        etap: 'przekład',
        jednostka: 'strony',
        zrobione: 4449,
        wszystkie: 5861,
        historia: [{ t: 9 * 60 * MIN, z: 4449 }],
        sesja: 'S1',
        utworzono: 9 * 60 * MIN,
        aktualizacja: 9 * 60 * MIN,
      },
    },
  })
  POCZATEK(on)

  await $.session.start({ cwd: 'C:/x', surface: 'desktop', isInteractive: true })
  // 4449 / 5861 = 75,9…%: desktop odrzuca „75.909…%” razem z całym wierszem moda.
  for (const surface of ['desktop', 'vscode', 'mobile', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PASEK, surface })
    expect((await ui.find({ type: 'Text', text: /^75%$/ }))?.text).toBe('75%')
    const szerokosci = (await ui.findAll({ type: 'Box' })).map(b => b.props.width).filter(w => typeof w === 'string' && w !== '100%')
    expect(szerokosci).toEqual(['75%'])
    await ui.unmount()
  }
})

test('pasek pokazuje najświeższy odczyt limitów z dowolnej sesji konta, a stary go nie przykrywa', async ($, on) => {
  const zegar = mock.clock(on, { now: Date.parse('2026-12-10T12:00:00Z') })
  // Inna sesja tego konta zapisała 2 h temu: 50% limitu 7 dni.
  mock.store(on, {
    'limity:domyslne': { t: Date.parse('2026-12-10T10:00:00Z'), limity: [{ kind: 'seven_day', percentUsed: 50 }] },
  })
  POCZATEK(on)
  // Ta sesja pamięta starszy odczyt (27%) sprzed przerwy.
  let limity = [{ kind: 'seven_day', percentUsed: 27 }]
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1_000_000 }, rateLimits: limity } }))

  await $.session.start({ cwd: 'C:/x', surface: 'desktop', isInteractive: true })
  let ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^50%$/ }))?.text).toBe('50%')
  expect(await ui.find({ type: 'Text', text: /^27%$/ })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /odczyt limitów/ }))?.text).toBe('odczyt limitów 2 h temu')
  await ui.unmount()

  // Nowa odpowiedź API w tej sesji: 61%. Silnik zgłasza zmianę limitów.
  await zegar.advance(60_000)
  limity = [{ kind: 'seven_day', percentUsed: 61 }]
  await $.session.measure({ context: { window: 1_000_000 }, rateLimits: limity, changed: ['rateLimits'] })
  ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^61%$/ }))?.text).toBe('61%')
  expect(await ui.find({ type: 'Text', text: /odczyt limitów/ })).toBe(undefined)
  await ui.unmount()
})

test('kolejność mierników, okno odnowione po odczycie i kontekst wobec progu kompaktowania', () => {
  const teraz = Date.parse('2026-12-10T12:00:00Z')
  const m = mierniki(
    95,
    [
      { kind: 'five_hour', percentUsed: 91, resetsAt: '2026-12-10T11:00:00Z' },
      { kind: 'seven_day', percentUsed: 12 },
    ],
    teraz,
  )
  // Okno 5 h odnowiło się o 11:00, po odczycie: jego 91% już nie obowiązuje.
  expect(m.map(x => `${x.etykieta}:${x.procent ?? '-'}`)).toEqual(['kontekst:95', 'limit 5 h:-', 'limit 7 dni:12'])
  // Kolejność stała, choć API podało limity odwrotnie; profil bez okien planu ma samo kółko kontekstu.
  const odwrotnie = mierniki(10, [{ kind: 'seven_day', percentUsed: 30 }, { kind: 'five_hour', percentUsed: 5 }], teraz)
  expect(odwrotnie.map(x => x.etykieta)).toEqual(['kontekst', 'limit 5 h', 'limit 7 dni'])
  expect(mierniki(undefined, [], teraz)).toEqual([{ etykieta: 'kontekst' }])
  expect(kontekstProcent({ tokens: 400, window: 1000, percent: 40, breakdown: { rawMaxTokens: 800 } })).toBe(50)
  expect(znakKolka(0)).toBe('○')
  expect(znakKolka(95)).toBe('●')
  expect(pierscien(undefined)).not.toContain('stroke-dasharray')
})

test('reguła meldowania trafia do promptu systemowego tylko z narzędziem melduj i nie w -p', async ($, on) => {
  on('prompt.compose', () => ({ sections: [{ id: 'intro', text: 'Jesteś Claude.', scope: 'shared' as const }] }))
  const wejscie = { model: 'm', promptModel: 'm', surfaces: ['desktop' as const], outputStyle: null }

  const z = await $.prompt.compose({ ...wejscie, tools: ['Read', NARZEDZIE], traits: [] })
  expect(z.sections.map(x => x.id)).toEqual(['intro', 'postep:regula'])
  expect(z.sections[1]?.text).toContain('podagent nie melduje')

  const bez = await $.prompt.compose({ ...wejscie, tools: ['Read'], traits: [] })
  expect(bez.sections.map(x => x.id)).toEqual(['intro'])

  const druk = await $.prompt.compose({ ...wejscie, tools: ['Read', NARZEDZIE], traits: ['print'] })
  expect(druk.sections.map(x => x.id)).toEqual(['intro'])
})
