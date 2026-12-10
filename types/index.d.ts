/** Jeden wiersz paska: projekt (i etap) z policzonym procentem i szacunkiem. */
export type Wiersz = {
  /** Klucz projektu w magazynie: nazwa i etap, małymi literami. */
  klucz: string
  /** Nazwa do wyświetlenia: „projekt · etap”. */
  nazwa: string
  jednostka: string
  zrobione: number
  wszystkie: number
  /** Cały procent, w dół: 100 dopiero, gdy zrobione = wszystkie. */
  procent: number
  /** Jednostki na godzinę pracy; brak, gdy za mało meldunków. */
  tempoNaGodzine?: number
  /** Minuty pracy do końca; brak, gdy nie ma tempa. */
  zostaloMin?: number
  /** Czas ostatniego meldunku, w milisekundach `$.clock.now()`. */
  aktualizacja: number
}

declare module 'claude-code' {
  interface PluginState {
    postep: {
      /** Klucze projektów, które pasek tej sesji pokazuje, najnowszy pierwszy. */
      klucze: Shaped<string[]>
      /** Policzone wiersze paska tej sesji. */
      wiersze: Shaped<Wiersz[]>
      /** Pasek ukryty poleceniem `/postep ukryj`. */
      ukryty: boolean
    }
  }
}
