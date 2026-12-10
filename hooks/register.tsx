import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Miernik, Wiersz } from '../types'
import { czysc, dopisz, doResetu, klucz, kontekstProcent, mierniki, opis, podsumuj, przytnij, sprawdz, wiek } from './liczenie'
import type { Projekt } from './liczenie'

const NARZEDZIE = 'mcp__postep__melduj'
const MAGAZYN = 'projekty'
/** Tyle projektów naraz pokazuje pasek jednej sesji. */
const W_PASKU = 3
/** Projekt z folderu sesji wraca do paska, gdy meldowano go w tylu ostatnich dniach. */
const SWIEZY_DNI = 14

const klucze = atom({ plugin: 'postep', key: 'klucze' } as const, [], { shape: 'klucze-1' })
const wiersze = atom({ plugin: 'postep', key: 'wiersze' } as const, [], { shape: 'wiersze-1' })
const ukryty = atom({ plugin: 'postep', key: 'ukryty' } as const, false)
const uzycie = atom({ plugin: 'postep', key: 'uzycie' } as const, { mierniki: [] }, { shape: 'uzycie-1' })

const OPIS_NARZEDZIA = [
  'Melduje postęp projektu przekładowego (tłumaczeniowego) albo prawnego. Pasek nad polem wpisywania pokazuje wtedy',
  'procent i szacunek czasu pracy do końca, liczony przez mod z tempa kolejnych meldunków (także z poprzednich sesji).',
  'Wywołuj na początku pracy nad projektem (zrobione = stan wyjściowy), po każdej skończonej porcji (partia segmentów,',
  'strony, pozycje, punkty opinii, pytania) i na końcu etapu. Podawaj liczby zliczone, nie szacowane,',
  'zawsze łącznie dla całego etapu: gdy pracuje kilku agentów, melduje koordynator, nie każdy agent swoją część.',
  'Ten sam projekt zawsze pod tą samą nazwą, np. „umowa najmu EN-PL” albo „opinia – spółka”.',
  'etap: np. przekład, weryfikacja, redakcja, analiza; każdy etap ma osobny pasek i osobne tempo.',
].join(' ')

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

/** Czyta kontekst i limity planu (jak /context i pasek stanu) i zapisuje je dla dolnego wiersza. */
async function odswiezUzycie($: EngineInterface): Promise<void> {
  try {
    const u = await $.session.usage({ breakdown: 'summary' })
    const nowe = mierniki(kontekstProcent(u.context), u.rateLimits)
    if (JSON.stringify(nowe) !== JSON.stringify((await read($, uzycie)).mierniki)) {
      await update($, uzycie, () => ({ mierniki: nowe }))
    }
  } catch {
    // Sesja jeszcze nie związana albo brak odczytu: wiersz zostaje, jaki był.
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

    return next(e)
  })

  // Koniec tury i ruch limitu planu to chwile, gdy liczby dolnego wiersza się zmieniają.
  on('turn.complete', async ($, e, next) => {
    const wynik = await next(e)
    if (e.agentId === undefined) await odswiezUzycie($)

    return wynik
  })

  on('session.measure', async ($, e, next) => {
    const wynik = await next(e)
    await odswiezUzycie($)

    return wynik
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
    const dolny = (await read($, uzycie)).mierniki
    if (lista.length === 0 && dolny.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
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
        <Text dimColor size="footnote">{m.etykieta}</Text>
        {m.procent === undefined ? (
          <Text dimColor size="footnote">brak odczytu</Text>
        ) : (
          <Box flexDirection="row" columnGap={1} alignItems="center">
            <Box width={8} height={gruby} backgroundColor="userMessageBackground">
              <Box width={`${Math.min(100, m.procent)}%`} height={gruby} backgroundColor={kolor(m.procent)} />
            </Box>
            <Text weight="semibold" size="footnote" tabular {...(m.procent >= 70 ? { color: kolor(m.procent) } : {})}>
              {`${m.procent}%`}
            </Text>
            {m.reset !== undefined && m.reset > teraz && (
              <Text dimColor size="footnote">{doResetu(m.reset - teraz)}</Text>
            )}
          </Box>
        )}
      </Box>
    )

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
          <Box key="postep-uzycie" flexDirection="row" flexWrap="wrap" columnGap={3} rowGap={0.25}>
            {dolny.map(wskaznik)}
          </Box>
        )}
      </Box>
    )
  })
}
