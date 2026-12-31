# Google Health MCP: instrukcja po polsku

Dzięki temu Claude może czytać Twoje dane z Fitbita lub Pixel Watcha: sen, HRV, tętno spoczynkowe, kroki, strefy tętna, SpO2, oddech i treningi. Narzędzie jest darmowe, ma dostęp tylko do odczytu i działa na Twoim własnym serwerze.

## Jak korzystać

Pytaj Claude'a normalnie, po polsku:

- „Jak spałem dziś w nocy? Czy jestem zregenerowany na mocny trening?”
- „Pokaż HRV i tętno spoczynkowe z ostatnich 2 tygodni.”
- „Ile miałem kroków i minut w strefach w listopadzie?”
- „Jakie treningi zapisał zegarek w tym tygodniu?”
- „Jak zmieniała się moja waga i tkanka tłuszczowa od września?”
- „Czy temperatura skóry w nocy była podwyższona w tym tygodniu?”

Dostępne dane: sen, HRV, tętno spoczynkowe i w ciągu dnia, strefy tętna, SpO₂, częstość oddechu, temperatura skóry, aktywność (kroki, dystans, piętra, przewyższenia, kalorie, czas siedzenia), treningi z trasami GPS, VO₂ max, waga, tkanka tłuszczowa, BMI, jedzenie i woda, glukoza, EKG, powiadomienia o nieregularnym rytmie i sesje mindfulness. Narzędzie zwraca tylko to, co mierzy Twoje urządzenie albo co wpisujesz w aplikacji.

Sen jest przypisany do dnia, w którym się obudziłeś. Dane pojawiają się po synchronizacji opaski z aplikacją na telefonie.

## Instalacja

Działa w Claude na iOS, Androidzie, w przeglądarce i na komputerze. Potrzebujesz konta Google, którym logujesz się w aplikacji Fitbit / Google Health na telefonie, oraz darmowych kont GitHub i Cloudflare. Bez terminala. Używasz tylko Claude Desktop na Macu? [Wersja lokalna](#wersja-lokalna-claude-desktop-na-macu) nie wymaga GitHuba ani Cloudflare.

**1. Utwórz klucz Google.** Otwórz stronę [aplikacji osobistej](https://console.cloud.google.com/auth/overview/personal).

   > **Najpierw sprawdź konto w prawym górnym rogu.** Musi to być konto Google, którego używasz w aplikacji Fitbit / Google Health na telefonie. Klucz działa tylko dla konta, które go utworzyło.

   Wypełnij ją tak (w nawiasach nazwy po angielsku) i kliknij *Dalej* (*Continue*):
   - **Projekt** (*Select project*): zostaw tworzenie nowego projektu
   - **Typ aplikacji** (*Application type*): aplikacja internetowa (*Web application*)
   - **Nazwa** (*Name*): zostaw proponowaną, widzisz ją tylko Ty
   - **Źródła JavaScript** (*Authorised JavaScript origins*): zostaw puste
   - **URI przekierowania** (*Authorised redirect URIs*): dodaj `http://localhost:8765/oauth/callback`
   - **Klient dla agenta AI** (*Use this client for an AI-powered agent*): zaznacz, Google wymaga tego dla serwerów MCP
   - **Zasady dotyczące danych użytkowników** (*Google API services user data policy*): przeczytaj i zaznacz zgodę

   Zapisz teraz **Client ID** i **Client secret** (albo pobierz plik JSON): Google pokazuje secret tylko raz.

**2. Włącz Google Health API.** Otwórz [stronę API](https://console.cloud.google.com/apis/library/health.googleapis.com), sprawdź u góry, czy wybrany jest projekt z kroku 1 (`personal-mode-app`), i kliknij **Włącz**.

**3. Uruchom swój serwer.** Kliknij przycisk, zaloguj się, wybierz swoje konto GitHub i wklej Client ID oraz Client secret.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/stasnowaczyk/google-health-mcp)

   > **Nie ma Twojego konta GitHub na liście?** Wybierz *New GitHub connection* i zatwierdź na GitHubie. Jeśli trafisz na stronę *Select a repository*, zostaw ją, wróć tutaj i kliknij przycisk jeszcze raz.

**4. Otwórz adres nowego serwera** (`https://….workers.dev`). Zobaczysz tam dwa adresy do skopiowania:
   - URI przekierowania: dodaj go w [kliencie Google](https://console.cloud.google.com/auth/clients) i kliknij **Zapisz**,
   - adres connectora: w Claude w przeglądarce lub na komputerze otwórz [Connectors](https://claude.ai/customize/connectors), wybierz **Add → Add custom connector** i wklej go. Potem działa też w aplikacji na telefonie. Darmowy plan Claude pozwala na jeden własny connector.

**5. Kliknij Connect**, zaloguj się przez Google i zaznacz **wszystkie** zgody.

Gotowe. Zapytaj Claude'a, jak spałeś.

Serwer dla rodziny i zwykła aplikacja Google (gdy aplikacja osobista nie działa) są opisane w [README](../README.md#setup).

### Wersja lokalna (Claude Desktop na Macu)

Zrób kroki 1 i 2. Potem pobierz [`google-health-mcp.mcpb`](https://github.com/stasnowaczyk/google-health-mcp/releases/latest/download/google-health-mcp.mcpb), kliknij go dwa razy i wklej Client ID oraz Client secret. Przy pierwszym pytaniu otworzy się logowanie Google: zaznacz wszystkie zgody i zapytaj jeszcze raz.

## Aktualizacje

Twoja kopia nie aktualizuje się sama. Gdy wyjdzie nowa wersja, Claude Ci o tym powie, najwyżej raz w tygodniu.

**Za pierwszym razem** podłącz serwer do forka tego repozytorium:

1. [Zrób fork repozytorium](https://github.com/stasnowaczyk/google-health-mcp/fork).
2. W [panelu Cloudflare](https://dash.cloudflare.com/?to=/:account/workers-and-pages) otwórz swój Worker, wejdź w **Settings → Builds** i kliknij **Disconnect**. Potem kliknij **Connect** i wybierz swój fork oraz gałąź `main`. Formularz może podpowiadać stare repozytorium, więc je zmień.
3. Uruchom pierwszy build commitem: otwórz swój fork na GitHubie, kliknij **Add file → Create new file**, nazwij plik `start.txt`, wpisz cokolwiek i kliknij **Commit changes**. Nowa wersja zadziała po kilku minutach.
4. Masz wersję starszą niż 1.5.2? Rozłącz connector w Claude i połącz go ponownie, żeby wykryć Twoją strefę czasową.

**Za każdym następnym razem** otwórz swój fork na GitHubie i kliknij **Sync fork → Update branch**. Cloudflare wdroży zmiany w kilka minut.

Żeby zobaczyć swoją wersję, poproś Claude'a o sprawdzenie połączenia z Google Health. Jeśli Twój Worker ma inną nazwę, Cloudflare może otworzyć w Twoim forku pull request, który ją zmienia. Możesz go zignorować.

**Wersja lokalna:** pobierz [najnowsze rozszerzenie](https://github.com/stasnowaczyk/google-health-mcp/releases/latest/download/google-health-mcp.mcpb) i kliknij je dwa razy. Jeśli instalowałeś z terminala, zamknij Claude Desktop (⌘Q) i otwórz go ponownie.

## Problemy

| Objaw | Co zrobić |
|---|---|
| `redirect_uri_mismatch` | Adres przekierowania w Google musi się zgadzać co do znaku. Nowy może zacząć działać po ponad 5 minutach. |
| `invalid_client` | Client ID lub secret w Cloudflare jest błędny. Weź je z [klienta Google](https://console.cloud.google.com/auth/clients) (jeśli nie masz już secretu, dodaj nowy) i podmień w Workerze w *Settings → Variables and Secrets*. |
| „The Google Health API is not enabled” | Zrób krok 2 z właściwym projektem. |
| „not linked to Google Health” | Użyj konta Google, którym logujesz się w aplikacji Fitbit / Google Health na telefonie. Jeśli klucz powstał na innym koncie, powtórz krok 1 na właściwym. |
| „old Fitbit account” | Wyloguj się z aplikacji Fitbit / Google Health na telefonie i zaloguj ponownie przez *Continue with Google*. |
| „Missing permission” | Rozłącz connector w Claude, połącz ponownie i zaznacz wszystkie zgody. |
| „access expired or was revoked” | Połącz connector ponownie (lokalnie: uruchom `setup` jeszcze raz). |
| `client_user_mismatch` | Aplikacja osobista działa tylko dla konta, które ją utworzyło. Połącz ponownie i wybierz to konto. |
| Wdrożenie się nie udaje: brak subdomeny `workers.dev` | W panelu Cloudflare wdróż raz *Workers & Pages → Create → Hello World*, usuń go i spróbuj ponownie. |
| Brak danych z dzisiaj | Zsynchronizuj opaskę w aplikacji na telefonie. |
| Złe godziny | Połącz connector ponownie albo dodaj sekret `TIME_ZONE`, np. `Europe/Warsaw`. |

## Zastrzeżenia

Projekt jest nieoficjalny i niezależny. Nie jest powiązany z Google, Fitbit ani Anthropic. Nazwy Google, Google Health, Fitbit i Claude są znakami towarowymi ich właścicieli i służą tu tylko do opisu, z czym program współpracuje. To nie jest wyrób medyczny i nie daje porad medycznych. Wdrażając własną kopię, tworzysz własną aplikację w Google Cloud i odpowiadasz za przestrzeganie [warunków Google Health API](https://developers.google.com/health/policies/health-api-developer-terms-and-conditions). Program służy do odczytu własnych danych, nie do zbierania danych innych osób.
