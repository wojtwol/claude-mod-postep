import { expect, mock, test } from 'claude-code/testing'

import { czas, klucz, kontekstProcent, liczba, mierniki, opis, podsumuj, tempo } from './liczenie'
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
  expect(opis(w)).toBe('segmenty: 100\u00a0/\u00a0400 · tempo 100/h · do końca ok. 3 h pracy')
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
  expect(JSON.stringify(drugi.content)).toContain('do końca ok. 1 h 30 min pracy')

  // Inne odstępy i wielkość liter to ten sam projekt: jeden wiersz, nazwa z ostatniego meldunku.
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PASEK, surface })
    // Nazwa po lewej, wyraźny procent po prawej, pod nimi wykres i jedna linia szczegółów.
    expect((await ui.find({ type: 'Text', text: /^25%$/ }))?.props.weight).toBe('bold')
    expect((await ui.find({ type: 'Text', text: /umowa najmu/ }))?.text).toBe('umowa najmu EN-PL · Przekład')
    expect((await ui.find({ type: 'Text', text: /tempo/ }))?.text).toBe(
      'segmenty: 50\u00a0/\u00a0200 · tempo 100/h · do końca ok. 1 h 30 min pracy',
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

  const wynik = await $.tool.run({ tool_use_id: 'toolu_9', tool: NARZEDZIE, projekt: 'opinia', jednostka: 'pytania', zrobione: 12, wszystkie: 10 })
  expect(wynik.deny).toContain('przekracza')

  const ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /opinia/ })).toBe(undefined)
  await ui.unmount()
})

test('nowa sesja w tym samym folderze pokazuje niedokończony projekt', async ($, on) => {
  mock.clock(on, { now: 5 * 60 * MIN })
  mock.store(on, {
    projekty: {
      'opinia – najem · analiza': {
        projekt: 'opinia – najem',
        etap: 'analiza',
        jednostka: 'pytania',
        zrobione: 3,
        wszystkie: 12,
        historia: [
          { t: 0, z: 0 },
          { t: 60 * MIN, z: 3 },
        ],
        folder: 'C:\\Sprawy\\najem\\',
        utworzono: 0,
        aktualizacja: 60 * MIN,
      },
    },
  })
  on('command.register', () => ({ value: { command: 'postep' } }))
  on('tool.register', () => ({ value: { tool: NARZEDZIE } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: 'c:\\sprawy\\najem', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PASEK, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^25%$/ }))?.text).toBe('25%')
  await ui.unmount()

  const lista = await $.command.run({ command: 'postep', args: '', ...Z_KLAWIATURY })
  expect(JSON.stringify(lista)).toContain('opinia – najem · analiza: 25%')
})

test('dolny wiersz: kontekst, limit 5 h i limit 7 dni, także bez projektów', async ($, on) => {
  mock.clock(on, { now: Date.parse('2026-12-10T12:00:00Z') })
  mock.store(on)
  on('command.register', () => ({ value: { command: 'postep' } }))
  on('tool.register', () => ({ value: { tool: NARZEDZIE } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { tokens: 460_000, window: 1_000_000, percent: 46 },
      // Bez okna 5 h: wskaźnik zostaje i mówi, że nie ma odczytu.
      rateLimits: [{ kind: 'seven_day', percentUsed: 44.4, resetsAt: '2026-12-13T12:00:00Z' }],
    },
  }))

  await $.session.start({ cwd: 'C:/x', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PASEK, surface })
    expect((await ui.find({ type: 'Text', text: /^kontekst$/ }))?.text).toBe('kontekst')
    expect((await ui.find({ type: 'Text', text: /^46%$/ }))?.text).toBe('46%')
    expect((await ui.find({ type: 'Text', text: /^limit 5 h$/ }))?.text).toBe('limit 5 h')
    expect((await ui.find({ type: 'Text', text: /^brak odczytu$/ }))?.text).toBe('brak odczytu')
    expect((await ui.find({ type: 'Text', text: /^44%$/ }))?.text).toBe('44%')
    expect((await ui.find({ type: 'Text', text: /^reset za 3 dni$/ }))?.text).toBe('reset za 3 dni')
    await ui.unmount()
  }
})

test('kolejność mierników i kontekst wobec progu kompaktowania', () => {
  const m = mierniki(95, [
    { kind: 'five_hour', percentUsed: 91 },
    { kind: 'seven_day', percentUsed: 12 },
  ])
  expect(m.map(x => `${x.etykieta}:${x.procent}`)).toEqual(['kontekst:95', 'limit 5 h:91', 'limit 7 dni:12'])
  expect(kontekstProcent({ tokens: 400, window: 1000, percent: 40, breakdown: { rawMaxTokens: 800 } })).toBe(50)
})
