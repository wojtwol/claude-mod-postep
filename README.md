# postep

Mod Claude Code: postęp projektów przekładowych i prawnych w procentach, z szacunkiem czasu pracy do końca, w pasku nad polem wpisywania.

## Instalacja

Najprościej: napisz swojemu Claude Code (aplikacja desktopowa, karta Code, albo terminal):

```
Zainstaluj mi mod z https://github.com/wojtwol/claude-mod-postep
```

Claude zainstaluje mod dla wszystkich sesji i dopisze do Twojego globalnego pliku instrukcji (`CLAUDE.md`) krótką regułę: w projektach tłumaczeniowych meldować postęp. Poprosi Cię o zgodę na oba kroki.

### Dla Claude'a, który instaluje ten mod

1. Sprawdź wersję Claude Code: potrzebna 2.1.287 lub nowsza (`claude --version`). Jeśli `claude` nie jest w PATH (częste na Windowsie), użyj pełnej ścieżki `%USERPROFILE%\.local\bin\claude.exe` (PowerShell: `& "$env:USERPROFILE\.local\bin\claude.exe"`).
2. Zainstaluj dla wszystkich sesji, dwoma poleceniami (bez pytań interaktywnych):
   ```
   claude plugin marketplace add wojtwol/claude-mod-postep
   claude plugin install postep@wojtwol-mody --scope user
   ```
3. Potwierdź poleceniem `claude plugin list`, że `postep@wojtwol-mody` jest włączony.
4. Dopisz regułę do globalnego pliku instrukcji osoby: `~/.claude/CLAUDE.md` (Windows: `%USERPROFILE%\.claude\CLAUDE.md`; jeśli go nie ma, utwórz go). Jeśli nie ma w nim jeszcze sekcji „Postęp projektów tłumaczeniowych (mod postep)”, dopisz na jego końcu dokładnie ten tekst (bez wcięcia), a reszty pliku nie zmieniaj:
   ```
   ## Postęp projektów tłumaczeniowych (mod postep)

   W każdym projekcie tłumaczeniowym postęp meldujemy narzędziem `melduj` (mod postep): na początku
   pracy nad pozycją albo dokumentem i po każdej partii (segmenty, strony), łącznie dla etapu
   (przekład, weryfikacja, redakcja); przy kilku agentach melduje koordynator. Liczby zliczone, nie
   szacowane; ten sam projekt zawsze pod tą samą nazwą.
   ```
5. Napisz osobie, że pasek pojawi się po pierwszym meldunku postępu w projekcie tłumaczeniowym (w nowych sesjach; w bieżącej może od razu), a `/postep` pokazuje listę projektów.

Ręcznie, w sesji Claude Code w terminalu: `/plugin install postep --marketplace wojtwol/claude-mod-postep` (na pytanie `Add marketplace?` – `y`, zakres `user`). W aplikacji desktopowej: + obok pola wpisywania, Plugins, Add marketplace z `wojtwol/claude-mod-postep`, potem Add plugin. Potem dopisz regułę z kroku 4 do swojego `CLAUDE.md`.

Aktualizacja do nowszej wersji: `claude plugin marketplace update wojtwol-mody`, potem `claude plugin update postep@wojtwol-mody`.

## Jak działa

- Claude melduje postęp narzędziem `melduj` (`mcp__postep__melduj`): projekt, etap (opcjonalnie), jednostka (segmenty, strony, pozycje, pytania…), liczby „zrobione” i „wszystkie”. Liczby zliczone, łącznie dla całego etapu; przy kilku agentach melduje koordynator.
- Reguła meldowania stoi w globalnym `CLAUDE.md` (krok 4 instalacji), a dodatkowo mod dopisuje ją do promptu systemowego (sekcja `postep:regula`) każdej rozmowy, która ma narzędzie `melduj`; pomija przebiegi bez ekranu (`-p`) i z `--bare`. Podagent nie melduje – melduje sesja główna.
- Pasek pokazuje jeden plik: ostatnio meldowany w tej sesji projekt i etap – nazwę, wykres, procent, liczby i czas pracy do końca. Pliki innych sesji nie wchodzą do paska (`/postep` pokazuje listę wszystkich, `/postep pokaż <nazwa>` przełącza pasek na wybrany).
- Szacunek: przyrosty między meldunkami przez czas między nimi. Odstęp dłuższy niż 90 min to przerwa – liczy się jako 90 min, gdy coś w nim przybyło, a jako zero, gdy nic. Szacunek pojawia się, gdy przybyło coś w co najmniej minucie pracy. Procent zaokrąglany w dół: 100% dopiero przy „zrobione = wszystkie”.
- Każdy etap ma osobne tempo. Pamięć moda trzyma do 100 projektów i 60 ostatnich meldunków każdego.
- Wznowiona albo ponownie uruchomiona sesja pokazuje od razu swój ostatni plik (mod pamięta, która sesja go meldowała).
- Dolny wiersz paska, także bez projektów: kółka z zapełnieniem kontekstu tej sesji (jak `/context`), limitem 5 h i limitem 7 dni planu, z czasem do odnowienia. Limit, którego profil nie ma (serwer go nie zgłasza), nie ma kółka. W terminalu kółko to znak ○ ◔ ◑ ◕ ●. Od 70% wskaźnik żółknie, od 90% czerwienieje; kontekst przed pierwszym odczytem pokazuje „brak odczytu”.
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
