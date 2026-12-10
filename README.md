# Fitbit MCP (lokalny, darmowy)

Twoje dane z Fitbita (sen, HRV, tętno spoczynkowe, kroki, strefy tętna, SpO2, oddech, treningi, VO2 max) bezpośrednio w **Claude Desktop**. Działa tylko na Twoim Macu, tylko do odczytu, za darmo.

Od listopada 2026 stare Fitbit Web API jest wyłączone, więc serwer korzysta z nowego **Google Health API** (tego samego konta Google, którego używasz w aplikacji Fitbit / Google Health).

---

## Jak korzystać (na co dzień)

Po prostu pytaj Claude'a w Claude Desktop, np.:

- „Jak spałem dziś w nocy?”
- „Pokaż mój sen i HRV z ostatnich 7 dni. Czy jestem zregenerowany?”
- „Porównaj tętno spoczynkowe z tego i zeszłego tygodnia.”
- „Ile miałem kroków i minut w strefach w listopadzie?”
- „Pokaż moje tętno w ciągu wczorajszego dnia co 5 minut.”
- „Jakie treningi zapisał Fitbit w tym tygodniu?”

Claude sam wybierze właściwe narzędzie. Daty możesz podawać normalnie („wczoraj”, „ostatni miesiąc”).

**Uwaga:** sen jest przypisany do dnia, w którym się obudziłeś. Dane pojawiają się po synchronizacji opaski z aplikacją na telefonie.

### Dostępne narzędzia

| Narzędzie | Co daje |
|---|---|
| `fitbit_daily_overview` | Szybki raport dnia: sen, HRV, tętno spoczynkowe (z średnią 7 dni), SpO2, oddech, kroki |
| `fitbit_sleep` | Sen: godziny, fazy (lekki/głęboki/REM), efektywność, wybudzenia, opcjonalnie oś czasu faz |
| `fitbit_hrv` | HRV (RMSSD, ms) dzień po dniu |
| `fitbit_resting_heart_rate` | Tętno spoczynkowe |
| `fitbit_spo2_and_breathing` | Saturacja i częstość oddechów w nocy |
| `fitbit_activity` | Kroki, dystans, Active Zone Minutes, kalorie |
| `fitbit_heart_rate_zones` | Minuty w strefach tętna (spalanie tłuszczu / cardio / szczyt) |
| `fitbit_heart_rate_intraday` | Tętno w ciągu dnia w oknach (np. co 5 min) |
| `fitbit_workouts` | Treningi zapisane przez Fitbit |
| `fitbit_vo2max` | Cardio fitness (VO2 max) |
| `fitbit_connection_status` | Sprawdza połączenie |

---

## Jednorazowa konfiguracja (ok. 10 minut)

### Krok 0: telefon
W aplikacji **Google Health / Fitbit** na telefonie upewnij się, że jesteś zalogowany kontem Google (tym, którego użyjesz niżej).

### Krok 1: projekt w Google Cloud (darmowy)
1. Wejdź na <https://console.cloud.google.com/projectcreate>, nazwa: `Fitbit MCP`, kliknij **Utwórz**.
2. Włącz API: <https://console.cloud.google.com/apis/library/health.googleapis.com> → **Włącz**.

### Krok 2: ekran zgody
1. <https://console.cloud.google.com/auth/overview> → **Rozpocznij**. Nazwa aplikacji: `Fitbit MCP`, e-mail: Twój. Odbiorcy: **Zewnętrzni**. Zapisz.
2. <https://console.cloud.google.com/auth/audience> → **Użytkownicy testowi → Dodaj** → Twój Gmail.
3. <https://console.cloud.google.com/auth/scopes> → **Dodaj lub usuń zakresy** → wyszukaj „Google Health API” i zaznacz trzy zakresy `.readonly`: **sleep**, **activity_and_fitness**, **health_metrics_and_measurements** → Aktualizuj → Zapisz.
4. (Opcjonalnie) **Opublikuj aplikację** na <https://console.cloud.google.com/auth/audience>, żeby logowanie nie wygasało co 7 dni. Google wymaga do tego strony domowej i polityki prywatności na stronie *Branding*. Bez publikacji wystarczy raz w tygodniu `./fitbit setup` (zapamiętuje klucz, tylko klikasz zgodę).

### Krok 3: klucz OAuth
1. <https://console.cloud.google.com/auth/clients> → **Utwórz klienta**.
2. Typ: **Aplikacja internetowa** (Web application), nazwa: `Fitbit MCP`.
3. **Autoryzowane identyfikatory URI przekierowania** → dodaj dokładnie:
   ```
   http://localhost:8765/oauth/callback
   ```
4. Utwórz i **pobierz plik JSON** (przycisk pobierania przy kliencie). Plik możesz też podać od razu: `./fitbit setup ~/Downloads/client_secret_….json`

### Krok 4: połącz
W Terminalu:
```bash
cd ~/Desktop/code/fitbit-mcp && ./fitbit setup
```
Przeciągnij pobrany plik JSON do okna Terminala i naciśnij Enter. Otworzy się przeglądarka:
- zaloguj się kontem Google,
- przy „Google nie zweryfikował tej aplikacji” kliknij **Zaawansowane → Przejdź do Fitbit MCP**,
- zaznacz **wszystkie** zgody.

Kreator zapisze tokeny w Pęku kluczy macOS i sam doda serwer do Claude Desktop.

### Krok 5
Zamknij Claude Desktop całkowicie (**⌘Q**) i uruchom ponownie. Gotowe.

---

## Przydatne komendy

```bash
cd ~/Desktop/code/fitbit-mcp
./fitbit status   # czy wszystko działa
./fitbit setup    # ponowne połączenie (np. gdy dostęp wygaśnie)
./fitbit logout   # cofnij dostęp i usuń tokeny
```

## Problemy

- **„Dostęp wygasł”** → `./fitbit setup` (zapamiętuje Twój klucz, wystarczy się zalogować). Jeśli dzieje się to co tydzień, aplikacja nie jest opublikowana (Krok 2.4).
- **„Konto nie jest połączone z Google Health”** → zaloguj się kontem Google w aplikacji na telefonie (Krok 0).
- **Brak danych z dzisiaj** → zsynchronizuj opaskę w aplikacji na telefonie.
- **`redirect_uri_mismatch`** → w Kroku 3 adres przekierowania musi być identyczny.
- **Claude nie widzi narzędzi** → `./fitbit status`, potem ⌘Q i ponowne uruchomienie Claude Desktop.

## Bezpieczeństwo i prywatność

- Tylko uprawnienia do **odczytu**; serwer niczego nie zapisuje w Twoim koncie.
- Client Secret i tokeny trzymane są w **Pęku kluczy (Keychain)**, nie w plikach. Token dostępu odświeża się automatycznie co godzinę.
- Dane idą wyłącznie: Google → Twój Mac → Claude Desktop.

## Dla dewelopera

Node ≥ 20, zależności: `@modelcontextprotocol/sdk`, `zod`. Kod w `src/`: `server.js` (narzędzia MCP), `api.js` (klient Google Health API, paginacja, limity 14/90 dni), `auth.js` (OAuth + odświeżanie), `keychain.js`, `setup.js` (kreator). Testy: `npm test`. Strefa czasowa: `Europe/Warsaw` (zmienna `FITBIT_MCP_TZ`).
