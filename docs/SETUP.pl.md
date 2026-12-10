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

## Która wersja?

- **Zdalna (polecana):** działa w Claude na telefonie, w przeglądarce, w Claude Desktop i w Projektach. Stoi na Twoim darmowym koncie Cloudflare.
- **Lokalna:** działa tylko w Claude Desktop na Macu.

## Krok 1: Google Cloud (dla obu wersji, ok. 10 min)

1. Na telefonie: w aplikacji Fitbit / Google Health bądź zalogowany kontem Google.
2. Utwórz projekt na <https://console.cloud.google.com/projectcreate>, nazwa `Google Health MCP`.
3. Włącz API na <https://console.cloud.google.com/apis/library/health.googleapis.com> → **Włącz**.
4. Skonfiguruj ekran zgody na <https://console.cloud.google.com/auth/overview> → **Rozpocznij**:
   - nazwa `Health MCP for Google Health` (Google nie pozwala, by nazwa aplikacji zaczynała się od nazwy jego produktu),
   - Twój e-mail,
   - odbiorcy: **Zewnętrzni**.
5. Na <https://console.cloud.google.com/auth/audience> → **Użytkownicy testowi** dodaj swój Gmail.
6. Dodaj zakresy na <https://console.cloud.google.com/auth/scopes> → **Dodaj lub usuń zakresy** → filtr „Google Health API”. Zaznacz wszystkie osiem zakresów tylko do odczytu: `sleep.readonly`, `activity_and_fitness.readonly`, `health_metrics_and_measurements.readonly`, `nutrition.readonly`, `ecg.readonly`, `irn.readonly`, `mindfulness.readonly`, `location.readonly` → Aktualizuj → Zapisz.
7. Utwórz klucz na <https://console.cloud.google.com/auth/clients/create> → typ **Aplikacja internetowa**. W polu **Autoryzowane URI przekierowania** dodaj:
   - dla wersji lokalnej: `http://localhost:8765/oauth/callback`,
   - dla wersji zdalnej: `https://<twój-worker>.workers.dev/callback`. Ten adres dodasz po kroku 2A.

   Kliknij **Utwórz** i **pobierz plik JSON**.

**Żeby logowanie nie wygasało co 7 dni:**
1. Na stronie **Branding** wpisz:
   - stronę domową: `https://github.com/stasnowaczyk/google-health-mcp`,
   - politykę prywatności: `https://github.com/stasnowaczyk/google-health-mcp/blob/main/PRIVACY.md`.
2. Na stronie **Odbiorcy** kliknij **Opublikuj aplikację**.

Weryfikacja Google nie jest potrzebna do własnego użytku. Przy logowaniu zobaczysz ostrzeżenie „niezweryfikowana aplikacja”: kliknij **Zaawansowane → Przejdź do…**.

## Krok 2A: wersja zdalna (bez terminala)

1. W README kliknij przycisk **Deploy to Cloudflare** i zaloguj się do Cloudflare. Konto jest darmowe.
2. Gdy Cloudflare zapyta o sekrety, wklej `GOOGLE_CLIENT_ID` i `GOOGLE_CLIENT_SECRET` z pobranego pliku JSON.
3. Po wdrożeniu skopiuj adres workera, np. `https://google-health-mcp.twojanazwa.workers.dev`. Dodaj `…/callback` jako URI przekierowania w Google (krok 1.7).
4. Zalecane: w Cloudflare (Worker → Settings → Variables and Secrets) dodaj sekret `ALLOWED_EMAILS` ze swoim Gmailem. Wtedy tylko to konto może się zalogować.
5. W Claude: **Ustawienia → Connectors → Add custom connector**:
   - nazwa `Google Health`,
   - adres `https://…workers.dev/mcp`.
6. Kliknij **Connect**, zaloguj się kontem Google i zaznacz wszystkie zgody.

Gotowe. Connector działa też w aplikacji Claude na telefonie.

## Krok 2B: wersja lokalna (Mac)

**Jednym kliknięciem (najprościej):** pobierz [`google-health-mcp.mcpb`](https://github.com/stasnowaczyk/google-health-mcp/releases/latest/download/google-health-mcp.mcpb) i kliknij go dwa razy. Claude Desktop pokaże ekran instalacji: wklej Client ID i Client Secret z pliku JSON (Krok 1) i kliknij *Install*. Przy pierwszym pytaniu o dane zdrowotne otworzy się strona logowania Google: zaloguj się, zaznacz wszystkie uprawnienia i zapytaj jeszcze raz. Nie potrzeba terminala ani Node.js.

**Albo z terminala.** Potrzebny Node.js 20+. Nie trzeba niczego klonować:

```bash
npx -y @stasnowaczyk/google-health-mcp setup ~/Downloads/client_secret_*.json
```

Zaloguj się w przeglądarce, potem zamknij Claude Desktop przez **⌘Q** i otwórz go ponownie.

Ta sama komenda z `status` sprawdza połączenie, z `setup` loguje ponownie, a z `logout` cofa dostęp.

## Koszty i limity

- **0 zł.** Google Health API i darmowy plan Cloudflare (100 tys. zapytań dziennie) w zupełności wystarczą.
- Bez publikacji aplikacji Google trzeba logować się ponownie co 7 dni.
- Jedna aplikacja Google może mieć do 100 użytkowników bez weryfikacji. Najprościej, żeby każdy postawił własną instancję.

## Problemy

| Objaw | Co zrobić |
|---|---|
| „access expired or was revoked” | Wersja zdalna: rozłącz i połącz connector ponownie. Wersja lokalna: uruchom `setup` ponownie. |
| „not linked to Google Health” | Zaloguj się tym samym kontem Google w aplikacji na telefonie. |
| `redirect_uri_mismatch` | Adres przekierowania w Google musi się zgadzać co do znaku. Nowy adres zaczyna działać po ok. 5 minutach, więc odczekaj i spróbuj ponownie. |
| Wdrożenie się nie udaje: brak subdomeny `workers.dev` | Nowe konto Cloudflare jej nie ma. W panelu kliknij raz *Workers & Pages → Create → Start with Hello World → Deploy*, co nada subdomenę. Potem usuń ten worker i wdróż ponownie. |
| Google po publikacji pisze „Your app requires verification” | To normalne przy danych zdrowotnych. **Nie** wysyłaj do weryfikacji i **nie** dodawaj logo, bo logo wymusza weryfikację. Do własnego użytku wszystko działa. |
| Brak danych z dzisiaj | Zsynchronizuj opaskę w aplikacji na telefonie. |
| „Access denied” | Twojego Gmaila nie ma w `ALLOWED_EMAILS`. |

## Zastrzeżenia

Projekt jest nieoficjalny i niezależny. Nie jest powiązany z Google, Fitbit ani Anthropic. Nazwy Google, Google Health, Fitbit i Claude są znakami towarowymi ich właścicieli i służą tu tylko do opisu, z czym program współpracuje. To nie jest wyrób medyczny i nie daje porad medycznych. Wdrażając własną kopię, tworzysz własną aplikację w Google Cloud i odpowiadasz za przestrzeganie [warunków Google Health API](https://developers.google.com/health/policies/health-api-developer-terms-and-conditions). Program służy do odczytu własnych danych, nie do zbierania danych innych osób.
