import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Miernik, Wiersz } from '../types'
import {
  czysc,
  czytajOdczyt,
  dopisz,
  doResetu,
  klucz,
  kolorProcentu,
  kontekstProcent,
  mierniki,
  opis,
  pierscien,
  podsumuj,
  przytnij,
  sprawdz,
  wiek,
  znakKolka,
} from './liczenie'
import type { Limit, OdczytLimitow, Projekt } from './liczenie'

const NARZEDZIE = 'mcp__postep__melduj'
const MAGAZYN = 'projekty'
/** Tyle projektów naraz pokazuje pasek jednej sesji. */
const W_PASKU = 3
/** Projekt z folderu sesji wraca do paska, gdy meldowano go w tylu ostatnich dniach. */
const SWIEZY_DNI = 14

const klucze = atom({ plugin: 'postep', key: 'klucze' } as const, [], { shape: 'klucze-1' })
const wiersze = atom({ plugin: 'postep', key: 'wiersze' } as const, [], { shape: 'wiersze-1' })
const ukryty = atom({ plugin: 'postep', key: 'ukryty' } as const, false)
const uzycie = atom({ plugin: 'postep', key: 'uzycie' } as const, { mierniki: [] }, { shape: 'uzycie-2' })
/** Odczyt limitów starszy niż to pasek oznacza dopiskiem z jego wiekiem. */
const STARY_ODCZYT_MS = 15 * 60 * 1000
/** Co tyle pasek sprawdza, czy inna sesja tego konta nie ma świeższego odczytu. */
const ODSWIEZ_MS = 60 * 1000

// Własne zmienne modułu: przeładowanie zaczyna je od nowa.
/** Limity, które ta sesja widziała ostatnio (JSON); brak przed pierwszym odczytem. */
let znaneLimity: string | undefined
/** Zegar odświeżania dolnego wiersza. */
let zegar: { cancel: () => void } | undefined

const OPIS_NARZEDZIA = [
  'Melduje postęp projektu przekładowego (tłumaczeniowego) albo prawnego. Pasek nad polem wpisywania pokazuje wtedy',
  'procent i szacunek czasu pracy do końca, liczony przez mod z tempa kolejnych meldunków (także z poprzednich sesji).',
  'Wywołuj na początku pracy nad projektem (zrobione = stan wyjściowy), po każdej skończonej porcji (partia segmentów,',
  'strony, pozycje, punkty opinii, pytania) i na końcu etapu. Podawaj liczby zliczone, nie szacowane,',
  'zawsze łącznie dla całego etapu: gdy pracuje kilku agentów, melduje koordynator, nie każdy agent swoją część.',
  'Ten sam projekt zawsze pod tą samą nazwą, np. „umowa najmu EN-PL” albo „opinia – spółka”.',
  'etap: np. przekład, weryfikacja, redakcja, analiza; każdy etap ma osobny pasek i osobne tempo.',
].join(' ')

/**
 * Reguła dla modelu w prompcie systemowym: dzięki niej meldowanie działa od instalacji,
 * bez dopisywania czegokolwiek do CLAUDE.md. Trafia tylko tam, gdzie jest narzędzie melduj.
 */
export const REGULA = [
  '# Postęp projektów (mod postep)',
  'W każdym projekcie tłumaczeniowym meldujesz postęp narzędziem mcp__postep__melduj: na początku pracy nad pozycją',
  'albo dokumentem i po każdej partii (segmenty, strony), łącznie dla etapu (przekład, weryfikacja, redakcja).',
  'Liczby zliczone, nie szacowane; ten sam projekt zawsze pod tą samą nazwą. Przy kilku agentach melduje',
  'koordynator (sesja główna); podagent nie melduje.',
].join('\n')

type Magazyn = Record<string, Projekt>

const jestObiektem = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const wczytaj = async ($: EngineInterface): Promise<Magazyn> => {
  const v = await $.store.get(MAGAZYN)

  return jestObiektem(v) ? (v as Magazyn) : {}
}

/** Zmienia magazyn tak, by dwie sesje meldujące naraz nie nadpisały sobie zmian. */
async function zmien($: EngineInterface, zmiana: (m: Magazyn) => Magazyn): Promise<Magazyn> {
  for (let proba = 0; proba < 5; proba += 1) {
    const stan = await $.store.get(MAGAZYN, { isVersioned: true })
    const m = jestObiektem(stan.value) ? (stan.value as Magazyn) : {}
    const nowy = przytnij(zmiana(m))
    const { isSet } = await $.store.set(MAGAZYN, nowy, { ifVersion: stan.version })
    if (isSet) return nowy
  }
  throw new Error('magazyn moda „postep” był zajęty przez inną sesję')
}

/** Liczy wiersze paska tej sesji z magazynu. */
async function odswiez($: EngineInterface, m?: Magazyn): Promise<Wiersz[]> {
  const magazyn = m ?? (await wczytaj($))
  const lista = (await read($, klucze))
    .filter(k => magazyn[k] !== undefined)
    .map(k => podsumuj(k, magazyn[k] as Projekt))
  await update($, wiersze, () => lista)

  return lista
}

/** Klucz odczytu limitów w magazynie: osobno dla każdego konta. */
async function kluczKonta($: EngineInterface): Promise<string> {
  const id = (await $.env.get('CLAUDE_CODE_ACCOUNT_UUID'))?.trim()

  return `limity:${id === undefined || id === '' ? 'domyslne' : id}`
}

/** Zapisuje odczyt, jeśli jest nowszy od zapisanego; zwraca najświeższy. */
async function zapiszOdczyt($: EngineInterface, k: string, nowy: OdczytLimitow): Promise<OdczytLimitow> {
  for (let proba = 0; proba < 5; proba += 1) {
    const stan = await $.store.get(k, { isVersioned: true })
    const stary = czytajOdczyt(stan.value)
    if (stary !== undefined && stary.t >= nowy.t) return stary
    const { isSet } = await $.store.set(k, nowy, { ifVersion: stan.version })
    if (isSet) return nowy
  }

  return nowy
}

/**
 * Kontekst tej sesji i limity planu: najświeższy odczyt z dowolnej sesji tego konta.
 * Sesja zna limity tylko z odpowiedzi na własne zapytania, więc odczyt trafia do
 * wspólnej pamięci, gdy jest świeży: po turze, gdy silnik zgłosił nowe limity, albo
 * gdy sesja zobaczyła inne liczby niż poprzednio. Odczyt sprzed przerwy (pierwszy
 * po starcie albo przeładowaniu) nie jest zapisywany, by nie przykrył świeższego.
 */
async function odswiezUzycie($: EngineInterface, opcje: { swiezy?: boolean; limity?: readonly Limit[] } = {}): Promise<void> {
  try {
    const teraz = await $.clock.now()
    let u: Awaited<ReturnType<EngineInterface['session']['usage']>> | undefined
    try {
      u = await $.session.usage({ breakdown: 'summary' })
    } catch {
      u = undefined
    }
    const sesja = [...(opcje.limity ?? u?.rateLimits ?? [])]
    const json = JSON.stringify(sesja)
    const zmiana = znaneLimity !== undefined && json !== znaneLimity
    znaneLimity = json

    const k = await kluczKonta($)
    let wspolny = czytajOdczyt(await $.store.get(k))
    if (sesja.length > 0 && (opcje.swiezy === true || zmiana)) {
      wspolny = await zapiszOdczyt($, k, { t: teraz, limity: sesja })
    }
    const limity = wspolny?.limity ?? sesja
    const poprzednie = await read($, uzycie)
    const kontekst = u !== undefined ? kontekstProcent(u.context) : poprzednie.mierniki.find(m => m.etykieta === 'kontekst')?.procent
    const nowe = { mierniki: mierniki(kontekst, limity, teraz), ...(wspolny !== undefined ? { odczytT: wspolny.t } : {}) }
    if (JSON.stringify(nowe) !== JSON.stringify(poprzednie)) await update($, uzycie, () => nowe)
  } catch {
    // Brak odczytu albo magazyn zajęty: wiersz zostaje, jaki był.
  }
}

const naGore = (lista: readonly string[], k: string): string[] => [k, ...lista.filter(x => x !== k)].slice(0, W_PASKU)

const tenSamFolder = (a?: string, b?: string): boolean =>
  a !== undefined && b !== undefined && a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase()

/** Projekt po nazwie podanej w poleceniu: dokładny klucz albo jedyne dopasowanie fragmentu. */
function znajdz(m: Magazyn, tekst: string): { k: string } | { blad: string } {
  const szukane = czysc(tekst).toLowerCase()
  if (szukane === '') return { blad: 'Podaj nazwę projektu.' }
  if (m[szukane] !== undefined) return { k: szukane }
  const pasujace = Object.keys(m).filter(k => k.includes(szukane))
  if (pasujace.length === 1) return { k: pasujace[0] as string }
  if (pasujace.length === 0) return { blad: `Nie ma projektu „${czysc(tekst)}”. /postep pokazuje listę.` }

  return { blad: `„${czysc(tekst)}” pasuje do kilku projektów: ${pasujace.join(', ')}. Podaj pełniejszą nazwę.` }
}

const POMOC = [
  'Polecenia moda „postep”:',
  '  /postep                – wszystkie projekty z procentem i szacunkiem',
  '  /postep pokaż <nazwa>  – dodaje projekt do paska tej sesji',
  '  /postep schowaj <nazwa> – zdejmuje projekt z paska tej sesji',
  '  /postep ukryj | pokaż  – chowa i przywraca cały pasek',
  '  /postep usuń <nazwa>   – usuwa projekt z pamięci moda',
  'Postęp melduje Claude narzędziem „melduj”; poproś np. „melduj postęp w pasku”.',
].join('\n')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'postep',
      description: 'Postęp projektów: lista, pokaż/schowaj w pasku, ukryj, usuń',
      argumentHint: '[pokaż|schowaj|usuń <nazwa> | ukryj | pomoc]',
    })
    await $.tool.register({
      name: 'melduj',
      title: 'Postęp projektu',
      description: OPIS_NARZEDZIA,
      isDeferred: false,
      isConcurrencySafe: true,
      inputSchema: {
        type: 'object',
        properties: {
          projekt: { type: 'string', description: 'Stała nazwa projektu, np. „umowa najmu EN-PL”.' },
          etap: { type: 'string', description: 'Etap, np. przekład, weryfikacja, redakcja, analiza. Opcjonalny.' },
          jednostka: { type: 'string', description: 'W czym liczysz: segmenty, strony, pozycje, punkty, pytania.' },
          zrobione: { type: 'number', minimum: 0, description: 'Ile jednostek jest zrobionych teraz (zliczone).' },
          wszystkie: { type: 'number', exclusiveMinimum: 0, description: 'Ile jednostek ma cały projekt albo etap.' },
        },
        required: ['projekt', 'jednostka', 'zrobione', 'wszystkie'],
      },
    })

    // Nowa sesja w folderze projektu od razu pokazuje jego niedokończone etapy.
    const m = await wczytaj($)
    const teraz = await $.clock.now()
    const zFolderu = Object.entries(m)
      .filter(([, p]) => tenSamFolder(p.folder, e.cwd) && p.zrobione < p.wszystkie)
      .filter(([, p]) => teraz - p.aktualizacja < SWIEZY_DNI * 24 * 3_600_000)
      .sort(([, a], [, b]) => b.aktualizacja - a.aktualizacja)
      .map(([k]) => k)
    const juz = await read($, klucze)
    await update($, klucze, () => [...juz, ...zFolderu.filter(k => !juz.includes(k))].slice(0, W_PASKU))
    await odswiez($, m)
    await odswiezUzycie($)
    // Odczyt innej sesji tego konta pojawia się tu bez czekania na własną turę.
    zegar?.cancel()
    zegar = $.clock.every(ODSWIEZ_MS, () => void odswiezUzycie($))

    return next(e)
  })

  // Koniec tury i ruch limitu planu to chwile, gdy liczby dolnego wiersza się zmieniają.
  on('turn.complete', async ($, e, next) => {
    const wynik = await next(e)
    if (e.agentId === undefined) await odswiezUzycie($, { swiezy: true })

    return wynik
  })

  on('session.measure', async ($, e, next) => {
    const wynik = await next(e)
    await odswiezUzycie($, { swiezy: e.changed.includes('rateLimits'), limity: e.rateLimits })

    return wynik
  })

  // Reguła meldowania w prompcie systemowym rozmowy, która dostaje narzędzie melduj.
  // Pomija przebiegi bez ekranu (-p, SDK) i prompt jednowierszowy (--bare): tam paska nie ma.
  on('prompt.compose', async ($, e, next) => {
    const wynik = await next(e)
    const bezPaska = e.traits.includes('print') || e.traits.includes('bare')
    if (bezPaska || !e.tools.includes(NARZEDZIE)) return wynik

    return { sections: [...wynik.sections, { id: 'postep:regula', text: REGULA, scope: 'session' as const }] }
  })

  on('tool.run', { tool: NARZEDZIE }, async ($, e) => {
    const meldunek = sprawdz(e as unknown as Record<string, unknown>)
    if (typeof meldunek === 'string') return { deny: `Postęp nie zapisany: ${meldunek}` }

    const k = klucz(meldunek.projekt, meldunek.etap)
    const teraz = await $.clock.now()
    const folder = await $.session.cwd()
    const m = await zmien($, stary => ({ ...stary, [k]: dopisz(stary[k], meldunek, teraz, folder) }))
    await update($, klucze, lista => naGore(lista, k))
    await update($, ukryty, () => false)
    const lista = await odswiez($, m)
    const w = lista.find(x => x.klucz === k) ?? podsumuj(k, m[k] as Projekt)

    // Narzędzie z serwera MCP odpowiada tekstem: wynik to ten sam tekst, który czyta model.
    const tekst = `${w.nazwa}: ${w.procent}% (${opis(w)}).`

    return { result: tekst, content: [{ type: 'text' as const, text: tekst }] }
  }).catch(() => ({ deny: 'Postęp nie zapisany: mod „postep” napotkał błąd. Spróbuj ponownie później.' }))

  on('command.run', { command: 'postep' }, async ($, e) => {
    const [slowo = '', ...reszta] = czysc(e.args).split(' ')
    const polecenie = slowo.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace('ł', 'l')
    const argument = reszta.join(' ')
    const m = await wczytaj($)

    if (polecenie === '' || polecenie === 'lista') {
      const teraz = await $.clock.now()
      const wpisy = Object.entries(m).sort(([, a], [, b]) => b.aktualizacja - a.aktualizacja)
      if (wpisy.length === 0) return { text: 'Brak projektów. Postęp pojawi się po pierwszym meldunku Claude’a.' }
      const wPasku = await read($, klucze)
      const wiersz = ([k, p]: [string, Projekt]) => {
        const w = podsumuj(k, p)
        const znak = wPasku.includes(k) ? '▸' : ' '

        return `${znak} ${w.nazwa}: ${w.procent}% · ${opis(w)} · ostatni meldunek ${wiek(teraz - p.aktualizacja)}`
      }

      return { text: ['Projekty (▸ – w pasku tej sesji):', ...wpisy.map(wiersz)].join('\n') }
    }

    if (polecenie === 'pomoc' || polecenie === 'help') return { text: POMOC }

    if (polecenie === 'ukryj') {
      await update($, ukryty, () => true)

      return { text: 'Pasek postępu ukryty. /postep pokaż przywraca go.' }
    }

    if (polecenie === 'pokaz' && argument === '') {
      await update($, ukryty, () => false)

      return { text: 'Pasek postępu widoczny.' }
    }

    if (polecenie === 'pokaz' || polecenie === 'schowaj' || polecenie === 'usun') {
      const trafienie = znajdz(m, argument)
      if ('blad' in trafienie) return { text: trafienie.blad }
      const { k } = trafienie

      if (polecenie === 'pokaz') {
        await update($, klucze, lista => naGore(lista, k))
        await update($, ukryty, () => false)
      } else if (polecenie === 'schowaj') {
        await update($, klucze, lista => lista.filter(x => x !== k))
      } else {
        await zmien($, stary => Object.fromEntries(Object.entries(stary).filter(([x]) => x !== k)))
        await update($, klucze, lista => lista.filter(x => x !== k))
      }
      await odswiez($)
      const co = { pokaz: 'jest w pasku', schowaj: 'zdjęty z paska', usun: 'usunięty z pamięci moda' }[polecenie]

      return { text: `Projekt „${k}” ${co}.` }
    }

    return { text: `Nie znam „${slowo}”.\n${POMOC}` }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    if (await read($, ukryty)) return next(e)
    const lista = await read($, wiersze)
    const stanUzycia = await read($, uzycie)
    const dolny = stanUzycia.mierniki
    if (lista.length === 0 && dolny.length === 0) return next(e)

    const tabela = $.ui.resolve(e)
    const { Box, Text } = tabela
    // Terminal nie rysuje SVG: tam kółko to znak ○ ◔ ◑ ◕ ●.
    const Svg = e.surface !== 'terminal' && 'Svg' in tabela ? tabela.Svg : undefined
    // Projekt zajmuje trzy wiersze (nazwa z procentem, wykres, szczegóły) i wiersz odstępu;
    // dolny wiersz z kontekstem i limitami – jeden i odstęp.
    const naDolny = dolny.length > 0 ? 2 : 0
    const miejsce = Math.min(lista.length, Math.max(lista.length > 0 ? 1 : 0, Math.floor((e.props.maxRows - naDolny + 1) / 4)))
    // W terminalu wykres ma wysokość jednego wiersza; gdzie indziej jest cienką kreską.
    const gruby = e.surface === 'terminal' ? 1 : 0.45
    const teraz = await $.clock.now()
    const kolor = (procent: number) => (procent >= 90 ? 'error' : procent >= 70 ? 'warning' : 'suggestion')
    const wskaznik = (m: Miernik) => (
      <Box key={`uzycie-${m.etykieta}`} flexDirection="row" columnGap={1} alignItems="center">
        {Svg !== undefined ? (
          <Svg source={pierscien(m.procent)} alt={`${m.etykieta}: ${m.procent === undefined ? 'brak odczytu' : `${m.procent}%`}`} width={22} height={22} />
        ) : (
          <Text {...(m.procent === undefined ? { dimColor: true } : { color: kolor(m.procent) })}>{znakKolka(m.procent)}</Text>
        )}
        {m.procent === undefined ? (
          <Text dimColor>brak odczytu</Text>
        ) : (
          <Text weight="semibold" tabular {...(m.procent >= 70 ? { color: kolorProcentu(m.procent) } : {})}>
            {`${m.procent}%`}
          </Text>
        )}
        <Text dimColor>{m.etykieta}</Text>
        {m.reset !== undefined && m.reset > teraz && (
          <Text dimColor size="footnote">{`· ${doResetu(m.reset - teraz)}`}</Text>
        )}
      </Box>
    )
    const staryOdczyt = stanUzycia.odczytT !== undefined && teraz - stanUzycia.odczytT > STARY_ODCZYT_MS

    return (
      <Box flexDirection="column" width="100%" rowGap={1} paddingX={e.surface === 'terminal' ? 0 : 1}>
        {lista.slice(0, miejsce).map(w => {
          const gotowe = w.zrobione >= w.wszystkie
          const wypelnienie = Math.min(100, Math.max(0, (w.zrobione / w.wszystkie) * 100))

          return (
            <Box key={`postep-${w.klucz}`} flexDirection="column" width="100%" rowGap={0.25}>
              <Box flexDirection="row" justifyContent="space-between" columnGap={2} width="100%">
                <Text weight="semibold" wrap="truncate-end">
                  {w.nazwa}
                </Text>
                <Text weight="bold" size="heading" tabular {...(gotowe ? { color: 'success' as const } : {})}>
                  {`${w.procent}%`}
                </Text>
              </Box>
              <Box width="100%" height={gruby} backgroundColor="userMessageBackground">
                <Box width={`${wypelnienie}%`} height={gruby} backgroundColor={gotowe ? 'success' : 'suggestion'} />
              </Box>
              <Text dimColor size="footnote" wrap="truncate-end">
                {opis(w)}
              </Text>
            </Box>
          )
        })}
        {dolny.length > 0 && (
          <Box key="postep-uzycie" flexDirection="row" flexWrap="wrap" justifyContent="space-around" alignItems="center" columnGap={3} rowGap={0.25}>
            {dolny.map(wskaznik)}
            {staryOdczyt && stanUzycia.odczytT !== undefined && (
              <Text dimColor size="footnote">{`odczyt limitów ${wiek(teraz - stanUzycia.odczytT)}`}</Text>
            )}
          </Box>
        )}
      </Box>
    )
  })
}
