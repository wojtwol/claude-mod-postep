# postep

Mod Claude Code: postęp projektów przekładowych i prawnych w procentach, z szacunkiem czasu pracy do końca, w pasku nad polem wpisywania.

## Instalacja

W sesji Claude Code w terminalu:

```
/plugin install postep --marketplace wojtwol/claude-mod-postep
```

Na pytanie o dodanie katalogu (`Add marketplace?`) odpowiedz `y`, potem wybierz zakres `user` (Enter). Mod działa od razu w tej sesji i w każdej następnej.

Z wiersza poleceń (PowerShell, bash):

```
claude plugin install postep --marketplace wojtwol/claude-mod-postep
```

W aplikacji desktopowej Claude (karta Code), gdzie `/plugin` nie działa: kliknij + obok pola wpisywania, potem Plugins, Add marketplace z `wojtwol/claude-mod-postep`, potem Add plugin. Mod zainstalowany z terminalu w zakresie `user` działa też w sesjach aplikacji desktopowej.

Wymaga Claude Code z modami (2.1.287 lub nowszy).

## Jak działa

- Claude melduje postęp narzędziem `melduj` (`mcp__postep__melduj`): projekt, etap (opcjonalnie), jednostka (segmenty, strony, pozycje, pytania…), liczby „zrobione” i „wszystkie”. Liczby zliczone, łącznie dla całego etapu; przy kilku agentach melduje koordynator.
- Pasek pokazuje nazwę, wykres, procent, liczby, tempo na godzinę i czas pracy do końca. Najwyżej 3 projekty naraz.
- Szacunek: przyrosty między meldunkami przez czas między nimi. Odstęp dłuższy niż 90 min to przerwa – liczy się jako 90 min, gdy coś w nim przybyło, a jako zero, gdy nic. Szacunek pojawia się, gdy przybyło coś w co najmniej minucie pracy. Procent zaokrąglany w dół: 100% dopiero przy „zrobione = wszystkie”.
- Każdy etap ma osobne tempo. Pamięć moda trzyma do 100 projektów i 60 ostatnich meldunków każdego.
- Nowa sesja w folderze projektu pokazuje od razu jego niedokończone etapy meldowane w ostatnich 14 dniach.
- Dolny wiersz paska, także bez projektów: kółka z zapełnieniem kontekstu tej sesji (jak `/context`), limitem 5 h i limitem 7 dni planu, z czasem do odnowienia. W terminalu kółko to znak ○ ◔ ◑ ◕ ●. Od 70% wskaźnik żółknie, od 90% czerwienieje; limit bez odczytu pokazuje „brak odczytu”.
- Limity planu: sesja zna je tylko z odpowiedzi na własne zapytania, więc każda sesja zapisuje swój świeży odczyt we wspólnej pamięci moda (osobno dla każdego konta, po `CLAUDE_CODE_ACCOUNT_UUID`; gdzie tej zmiennej nie ma, pod jednym wspólnym kluczem), a pasek pokazuje najświeższy odczyt z dowolnej sesji tego konta, sprawdzając go co minutę. Odczyt starszy niż 15 min ma dopisek z wiekiem; limit, którego okno odnowiło się po odczycie, pokazuje „brak odczytu”.

## Polecenia

- `/postep` – lista projektów z procentem, szacunkiem i wiekiem ostatniego meldunku
- `/postep pokaż <nazwa>`, `/postep schowaj <nazwa>` – projekt w pasku tej sesji albo poza nim
- `/postep ukryj`, `/postep pokaż` – chowa i przywraca cały pasek
- `/postep usuń <nazwa>` – usuwa projekt z pamięci moda

## Dane

Mod nie łączy się z siecią, nie czyta plików i nie uruchamia programów. W magazynie modu (`~/.claude/plugins/store/`) trzyma nazwy projektów i etapów, jednostki, liczby, godziny meldunków i folder sesji, z której przyszedł ostatni meldunek.

## Sprawdzanie

```
claude plugin validate <folder moda>
claude plugin test <folder moda>
```
