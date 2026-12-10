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

/** Jeden miernik dolnego wiersza: kontekst albo limit planu. */
export type Miernik = {
  /** „kontekst”, „limit 5 h”, „limit 7 dni”. */
  etykieta: string
  /** 0–100, zaokrąglone; brak, gdy API nie podało odczytu. */
  procent?: number
  /** Kiedy limit się odnowi, w milisekundach; brak dla kontekstu. */
  reset?: number
}

/**
 * Dolny wiersz paska: zapełnienie kontekstu tej sesji i limity planu z najświeższego
 * odczytu dowolnej sesji tego konta.
 */
export type Uzycie = {
  mierniki: Miernik[]
  /** Kiedy przyszedł pokazany odczyt limitów, w milisekundach; brak, gdy nieznane. */
  odczytT?: number
}

declare module 'claude-code' {
  interface PluginState {
    postep: {
      /** Kontekst i limity planu tej sesji. */
      uzycie: Shaped<Uzycie>
      /** Klucze projektów, które pasek tej sesji pokazuje, najnowszy pierwszy. */
      klucze: Shaped<string[]>
      /** Policzone wiersze paska tej sesji. */
      wiersze: Shaped<Wiersz[]>
      /** Pasek ukryty poleceniem `/postep ukryj`. */
      ukryty: boolean
    }
  }
}
