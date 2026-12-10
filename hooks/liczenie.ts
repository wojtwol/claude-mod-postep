// Obliczenia moda „postep”: bez `$`, żeby dało się je sprawdzić osobno.

import type { Miernik, Wiersz } from '../types'

/** Jeden meldunek: ile jednostek było zrobionych w danej chwili. */
export type Punkt = { t: number; z: number }

/** Projekt (albo etap projektu) tak, jak leży w magazynie moda. */
export type Projekt = {
  projekt: string
  etap?: string
  jednostka: string
  zrobione: number
  wszystkie: number
  historia: Punkt[]
  /** Folder sesji, z której przyszedł ostatni meldunek. */
  folder?: string
  /** Identyfikator sesji, z której przyszedł ostatni meldunek: po wznowieniu pokazuje ona swój plik. */
  sesja?: string
  utworzono: number
  aktualizacja: number
}

/** Wejście narzędzia `melduj`, po sprawdzeniu. */
export type Meldunek = {
  projekt: string
  etap?: string
  jednostka: string
  zrobione: number
  wszystkie: number
}

/**
 * Odstęp między meldunkami dłuższy niż to to przerwa: liczy się jako tyle pracy,
 * gdy coś w nim przybyło, a jako zero, gdy nic. Noc albo powrót do projektu po
 * dniu nie zaniża tempa, a meldunek co godzinę liczy się w całości.
 */
export const PRZERWA_MS = 90 * 60 * 1000
/** Tyle ostatnich meldunków projektu liczy się do tempa. */
export const MAX_PUNKTOW = 60
/** Tyle projektów trzyma magazyn; nadmiar – najdawniej meldowane – wypada. */
export const MAX_PROJEKTOW = 100

const GODZINA = 3_600_000

/** Nazwa bez zbędnych odstępów. */
export const czysc = (s: string): string => s.trim().replace(/\s+/g, ' ')

/** Klucz projektu i etapu: wielkość liter i odstępy nie tworzą nowego projektu. */
export const klucz = (projekt: string, etap?: string): string =>
  [czysc(projekt), etap === undefined ? '' : czysc(etap)].filter(s => s !== '').join(' · ').toLowerCase()

export const nazwa = (p: { projekt: string; etap?: string }): string =>
  [czysc(p.projekt), p.etap === undefined ? '' : czysc(p.etap)].filter(s => s !== '').join(' · ')

/**
 * Sprawdza wejście narzędzia. Zwraca meldunek albo tekst błędu dla modelu.
 */
export function sprawdz(wejscie: Record<string, unknown>): Meldunek | string {
  const { projekt, etap, jednostka, zrobione, wszystkie } = wejscie
  if (typeof projekt !== 'string' || czysc(projekt) === '') return 'Brak nazwy projektu (projekt).'
  if (czysc(projekt).length > 80) return 'Nazwa projektu ma więcej niż 80 znaków.'
  if (etap !== undefined && typeof etap !== 'string') return 'Etap musi być tekstem.'
  if (typeof etap === 'string' && czysc(etap).length > 40) return 'Nazwa etapu ma więcej niż 40 znaków.'
  if (typeof jednostka !== 'string' || czysc(jednostka) === '') return 'Brak jednostki (np. segmenty, strony, pozycje).'
  if (typeof zrobione !== 'number' || !Number.isFinite(zrobione) || zrobione < 0) return 'Pole zrobione musi być liczbą nieujemną.'
  if (typeof wszystkie !== 'number' || !Number.isFinite(wszystkie) || wszystkie <= 0) return 'Pole wszystkie musi być liczbą większą od zera.'
  if (zrobione > wszystkie) return `Zrobione (${zrobione}) przekracza wszystkie (${wszystkie}). Popraw liczby.`

  return {
    projekt: czysc(projekt),
    etap: typeof etap === 'string' && czysc(etap) !== '' ? czysc(etap) : undefined,
    jednostka: czysc(jednostka),
    zrobione,
    wszystkie,
  }
}

/** Dopisuje meldunek do projektu (albo zakłada projekt). Zmiana jednostki zaczyna historię od nowa. */
export function dopisz(stary: Projekt | undefined, m: Meldunek, teraz: number, folder?: string, sesja?: string): Projekt {
  const punkt: Punkt = { t: teraz, z: m.zrobione }
  const ciagla = stary !== undefined && stary.jednostka.toLowerCase() === m.jednostka.toLowerCase()

  return {
    projekt: m.projekt,
    etap: m.etap,
    jednostka: m.jednostka,
    zrobione: m.zrobione,
    wszystkie: m.wszystkie,
    historia: ciagla ? [...stary.historia, punkt].slice(-MAX_PUNKTOW) : [punkt],
    folder: folder ?? stary?.folder,
    sesja: sesja ?? stary?.sesja,
    utworzono: stary?.utworzono ?? teraz,
    aktualizacja: teraz,
  }
}

/**
 * Tempo w jednostkach na godzinę pracy: przyrosty między meldunkami przez czas
 * między nimi. Odstęp dłuższy niż PRZERWA_MS to przerwa: liczy się jako
 * PRZERWA_MS, gdy coś w nim przybyło, a jako zero, gdy nic. Spadek liczby
 * (korekta) nie odejmuje. Brak tempa, gdy nic nie przybyło albo minęła mniej
 * niż minuta pracy.
 */
export function tempo(historia: readonly Punkt[]): number | undefined {
  let ms = 0
  let przyrost = 0
  for (let i = 1; i < historia.length; i += 1) {
    const poprzedni = historia[i - 1]
    const ten = historia[i]
    if (poprzedni === undefined || ten === undefined) continue
    const odstep = Math.max(ten.t - poprzedni.t, 0)
    const przybylo = Math.max(0, ten.z - poprzedni.z)
    ms += odstep <= PRZERWA_MS ? odstep : przybylo > 0 ? PRZERWA_MS : 0
    przyrost += przybylo
  }
  if (przyrost <= 0 || ms < 60_000) return undefined

  return przyrost / (ms / GODZINA)
}

export function podsumuj(k: string, p: Projekt): Wiersz {
  const procent = Math.min(100, Math.floor((p.zrobione / p.wszystkie) * 100))
  const naGodzine = tempo(p.historia)
  const gotowe = p.zrobione >= p.wszystkie
  const zostaloMin =
    gotowe ? 0 : naGodzine === undefined ? undefined : Math.round(((p.wszystkie - p.zrobione) / naGodzine) * 60)

  return {
    klucz: k,
    nazwa: nazwa(p),
    jednostka: p.jednostka,
    zrobione: p.zrobione,
    wszystkie: p.wszystkie,
    procent: gotowe ? 100 : Math.min(99, procent),
    tempoNaGodzine: naGodzine,
    zostaloMin,
    aktualizacja: p.aktualizacja,
  }
}

/** „ok. 25 min”, „ok. 2 h 10 min”, „ok. 31 h”. */
export function czas(min: number): string {
  if (min < 60) return `ok. ${Math.max(5, Math.round(min / 5) * 5)} min`
  if (min < 600) {
    const h = Math.floor(min / 60)
    const m = Math.round((min - h * 60) / 10) * 10
    if (m === 60) return `ok. ${h + 1} h`
    return m === 0 ? `ok. ${h} h` : `ok. ${h} h ${m} min`
  }

  return `ok. ${Math.round(min / 60)} h`
}

/** Odstęp nierozdzielający: grupy cyfr i liczba z jednostką nie rozpadają się między wiersze. */
const NBSP = ' '

/** Liczba po polsku: grupy po trzy cyfry od pięciu cyfr wzwyż, przecinek dziesiętny. */
export function liczba(x: number): string {
  if (x < 10 && !Number.isInteger(x)) return x.toFixed(1).replace('.', ',')
  const calk = String(Math.round(x))

  return calk.length < 5 ? calk : calk.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)
}

/** Linia szczegółów pod wykresem, krótko: ile zrobione i ile pracy zostało. */
export function opis(w: Wiersz): string {
  const liczby = `${w.jednostka}: ${liczba(w.zrobione)}${NBSP}/${NBSP}${liczba(w.wszystkie)}`
  if (w.zrobione >= w.wszystkie) return `${liczby} · gotowe`
  if (w.zostaloMin === undefined) return liczby

  return `${liczby} · zostało ${czas(w.zostaloMin)} pracy`
}

/** „przed chwilą”, „12 min temu”, „3 h temu”, „2 dni temu”. */
export function wiek(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return 'przed chwilą'
  if (min < 60) return `${min} min temu`
  const h = Math.floor(min / 60)
  if (h < 48) return `${h} h temu`

  return `${Math.floor(h / 24)} dni temu`
}

/** Etykieta okna limitu planu: `five_hour` → „limit 5 h”, `seven_day` → „limit 7 dni”. */
export function etykietaLimitu(kind: string): string {
  const k = kind.toLowerCase()
  if (k.includes('five') || k.includes('5h') || k.includes('5_h')) return 'limit 5 h'
  if (k.includes('seven') || k.includes('7d') || k.includes('week')) return 'limit 7 dni'

  return `limit ${k.replace(/_/g, ' ')}`
}

/**
 * Zapełnienie kontekstu w procentach, liczone jak /context: wobec okna, przy którym
 * działa auto-kompaktowanie, gdy jest mniejsze od okna modelu.
 */
export function kontekstProcent(c: {
  tokens?: number
  window: number
  percent?: number
  breakdown?: { rawMaxTokens?: number }
}): number | undefined {
  const progKompaktowania = c.breakdown?.rawMaxTokens
  if (c.tokens !== undefined && progKompaktowania !== undefined && progKompaktowania > 0 && progKompaktowania < c.window) {
    return Math.min(100, Math.round((c.tokens / progKompaktowania) * 100))
  }

  return c.percent === undefined ? undefined : Math.round(c.percent)
}

/** Limit planu tak, jak podaje go API (`$.session.usage().rateLimits`). */
export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

/** Odczyt limitów wspólny dla sesji jednego konta: kiedy przyszedł i co mówił. */
export type OdczytLimitow = { t: number; limity: Limit[] }

/** Odczyt z magazynu, sprawdzony; brak, gdy nie ma albo ma zły kształt. */
export function czytajOdczyt(v: unknown): OdczytLimitow | undefined {
  if (typeof v !== 'object' || v === null) return undefined
  const { t, limity } = v as { t?: unknown; limity?: unknown }
  if (typeof t !== 'number' || !Array.isArray(limity)) return undefined
  const dobre = limity.filter(
    (l): l is Limit => typeof l === 'object' && l !== null && typeof l.kind === 'string' && typeof l.percentUsed === 'number',
  )

  return { t, limity: dobre }
}

/**
 * Mierniki dolnego wiersza: kontekst zawsze, potem limity, które podało API dla tego
 * profilu, w kolejności limit 5 h, limit 7 dni, inne. Profil bez okna 5 h nie ma jego
 * kółka. Limit, którego okno odnowiło się po odczycie, nie ma już procentu: odczyt
 * dotyczy poprzedniego okna.
 */
export function mierniki(kontekst: number | undefined, limity: readonly Limit[], teraz: number): Miernik[] {
  const z = limity.map((l): Miernik => {
    const reset = l.resetsAt === undefined ? NaN : Date.parse(l.resetsAt)
    const etykieta = etykietaLimitu(l.kind)
    if (!Number.isNaN(reset) && reset <= teraz) return { etykieta }

    return { etykieta, procent: Math.round(l.percentUsed), ...(Number.isNaN(reset) ? {} : { reset }) }
  })
  const PIERWSZE = ['limit 5 h', 'limit 7 dni']
  const stale = PIERWSZE.flatMap(e => z.filter(m => m.etykieta === e).slice(0, 1))

  return [
    { etykieta: 'kontekst', ...(kontekst === undefined ? {} : { procent: kontekst }) },
    ...stale,
    ...z.filter(m => !PIERWSZE.includes(m.etykieta)),
  ]
}

/** Kolor łuku: do 69% niebieski, 70–89% bursztynowy, od 90% czerwony. */
export const kolorProcentu = (procent: number): string => (procent >= 90 ? '#f7768e' : procent >= 70 ? '#e0af68' : '#7aa2f7')

/** Kółko jak w liczniku: szary tor i łuk zapełnienia od góry, zgodnie z ruchem wskazówek. */
export function pierscien(procent: number | undefined): string {
  const r = 8
  const obwod = 2 * Math.PI * r
  const tor = `<circle cx="11" cy="11" r="${r}" fill="none" stroke="#8a8f98" stroke-opacity="0.35" stroke-width="3"/>`
  const dlugosc = procent === undefined ? 0 : (Math.min(100, Math.max(0, procent)) / 100) * obwod
  const luk =
    dlugosc <= 0
      ? ''
      : `<circle cx="11" cy="11" r="${r}" fill="none" stroke="${kolorProcentu(procent ?? 0)}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${dlugosc.toFixed(2)} ${obwod.toFixed(2)}" transform="rotate(-90 11 11)"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22">${tor}${luk}</svg>`
}

/** Kółko w terminalu, który nie rysuje SVG: ○ ◔ ◑ ◕ ●. */
export function znakKolka(procent: number | undefined): string {
  if (procent === undefined || procent < 13) return '○'
  if (procent < 38) return '◔'
  if (procent < 63) return '◑'
  if (procent < 88) return '◕'

  return '●'
}

/** „reset za 25 min”, „reset za 3 h”, „reset za 4 dni”. */
export function doResetu(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000))
  if (min < 60) return `reset za ${min} min`
  const h = Math.round(min / 60)
  if (h < 48) return `reset za ${h} h`

  return `reset za ${Math.round(h / 24)} dni`
}

/** Przycina magazyn do MAX_PROJEKTOW, zostawiając najświeższe. */
export function przytnij(m: Record<string, Projekt>): Record<string, Projekt> {
  const wpisy = Object.entries(m)
  if (wpisy.length <= MAX_PROJEKTOW) return m

  return Object.fromEntries(wpisy.sort(([, a], [, b]) => b.aktualizacja - a.aktualizacja).slice(0, MAX_PROJEKTOW))
}
