// Obliczenia moda „postep”: bez `$`, żeby dało się je sprawdzić osobno.

import type { Wiersz } from '../types'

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
export function dopisz(stary: Projekt | undefined, m: Meldunek, teraz: number, folder?: string): Projekt {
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

/** Linia szczegółów pod wykresem: jednostki, tempo i czas do końca. */
export function opis(w: Wiersz): string {
  const liczby = `${w.jednostka}: ${liczba(w.zrobione)}${NBSP}/${NBSP}${liczba(w.wszystkie)}`
  if (w.zrobione >= w.wszystkie) return `${liczby} · gotowe`
  if (w.zostaloMin === undefined || w.tempoNaGodzine === undefined) return `${liczby} · szacunek czasu po kolejnym meldunku`

  return `${liczby} · tempo ${liczba(w.tempoNaGodzine)}/h · do końca ${czas(w.zostaloMin)} pracy`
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

/** Przycina magazyn do MAX_PROJEKTOW, zostawiając najświeższe. */
export function przytnij(m: Record<string, Projekt>): Record<string, Projekt> {
  const wpisy = Object.entries(m)
  if (wpisy.length <= MAX_PROJEKTOW) return m

  return Object.fromEntries(wpisy.sort(([, a], [, b]) => b.aktualizacja - a.aktualizacja).slice(0, MAX_PROJEKTOW))
}
