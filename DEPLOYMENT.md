# Wdrożenie HomeOps na Railway

Ten przewodnik przygotowuje wdrożenie aplikacji jako jednego obrazu Docker: frontend React/Vite, API NestJS i worker powiadomień działają w jednym procesie/usłudze. PostgreSQL działa jako osobna usługa Railway w tym samym regionie i komunikuje się przez prywatną sieć. Etap 7D przygotowuje pliki i procedurę; nie tworzy usług, nie ustawia domeny i nie wykonuje wdrożenia.

## QUICK START — pierwsze wdrożenie testowe

1. Utwórz prywatne repozytorium GitHub i wyślij branch `feature/production-readiness` zgodnie z komendami niżej. W Railway połącz to repozytorium i utwórz usługę aplikacji oraz osobną PostgreSQL w tym samym regionie. Pozostań w darmowym środowisku testowym, jeśli konto je udostępnia; nie dodawaj danych użytkowników.
2. W usłudze aplikacji ustaw build variable `VITE_CLERK_PUBLISHABLE_KEY` na testowy `pk_test_...` z Clerk Development. Ustaw runtime `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_ISSUER` i `CLERK_AUTHORIZED_PARTIES` z tej samej instancji Clerk. Użyj publicznego Railway URL jako dokładnego originu dla `CLERK_AUTHORIZED_PARTIES` i `FRONTEND_ORIGIN`.
3. Dodaj prywatną referencję PostgreSQL jako `DATABASE_URL`, ustaw `CLERK_BOOTSTRAP_EMAILS` na swój zweryfikowany testowy e-mail, `VITE_API_URL=/api` i `VITE_USE_MOCK_API=false`. Build i pre-deploy ustaw według sekcji poniżej. Nie podawaj prawdziwych danych ani produkcyjnych kluczy.
4. Wdróż test, sprawdź `/health`, zaloguj się testowym kontem, utwórz puste testowe gospodarstwo, zaproś drugie testowe konto i usuń `CLERK_BOOTSTRAP_EMAILS`. Sprawdź logowanie, SPA, API i migracje. Testowa baza i Clerk Development muszą być oddzielone od produkcji.

To jest test na publicznym Railway HTTPS URL. Produkcja wymaga własnej domeny, Clerk Production (`pk_live_...`/`sk_live_...`), osobnych danych Google OAuth, prawdziwego VAPID, planu backupów i limitu kosztów. Kroki produkcyjne są opisane osobno; nie kopiuj zmiennych ani bazy testowej do produkcji.

## Wymagania przed wdrożeniem produkcyjnym

- Prywatne repozytorium GitHub, zaufany dostęp administracyjny i konto Railway.
- Domena, której DNS możesz edytować. Produkcyjny Clerk wymaga kontrolowanej domeny.
- Osobna instancja Clerk Production oraz własne dane OAuth Google. Nie kopiuj kluczy ani sekretów z developmentu.
- Klucz VAPID publiczny i prywatny oraz prawdziwy adres kontaktowy dla `VAPID_SUBJECT`.
- Decyzja o limicie wydatków Railway. Bez pomiarów po uruchomieniu nie da się zagwarantować darmowego hostingu.

## 1. Pierwsze wysłanie kodu na prywatny GitHub

Utwórz puste prywatne repozytorium bez automatycznie dodanego README, licencji i `.gitignore`. Skopiuj jego adres HTTPS/SSH. Z repozytorium HomeOps sprawdź najpierw branch i stan pracy:

```powershell
git status --short --branch
git remote -v
```

Jeśli nie ma jeszcze remote, dodaj adres repozytorium i wyślij aktualny branch:

```powershell
git remote add origin <adres-prywatnego-repozytorium>
git push -u origin feature/production-readiness
```

Nie dodawaj `.env`, backupów ani kluczy. Railway powinien mieć dostęp tylko do prywatnego repozytorium i branchy, których używasz do wdrożeń. Ten przewodnik nie wysyła kodu za Ciebie.

## 2. Usługi Railway

1. Utwórz projekt Railway, a następnie usługę PostgreSQL.
2. Utwórz usługę aplikacji z repozytorium GitHub. Ustaw branch do wdrażania i pozostaw źródło repozytorium w katalogu głównym. Railway wykryje główny `Dockerfile`.
3. Ustaw region `Europe West (Amsterdam)` dla aplikacji i PostgreSQL. Railway identyfikuje go jako `europe-west4-drams3a`; oba serwisy powinny być w tym samym regionie.
4. W aplikacji ustaw pre-deploy command na:

   ```sh
   npm run db:migrate -- --db "$DATABASE_URL"
   ```

   Railway uruchamia pre-deploy przed podmianą działającej aplikacji i blokuje wdrożenie, gdy polecenie migracji zwróci błąd. Komenda musi używać prywatnego `DATABASE_URL` usługi PostgreSQL.
5. Ustaw healthcheck path `/health`, timeout 30 sekund, jedną replikę i restart po błędzie. `/health` jest lekkim liveness checkiem i nie zwraca szczegółów ani statusu danych. Pre-deploy migration blokuje rollout przy niedostępnej bazie. Nie ustawiaj własnego `PORT`: Railway przekazuje go procesowi.
6. Utwórz publiczną domenę HTTPS dla aplikacji w ustawieniach Networking. Połącz własną domenę i skonfiguruj wymagany rekord DNS, gdy będziesz gotowy na produkcyjny Clerk.
7. Włącz publiczny ruch HTTP wyłącznie dla usługi aplikacji. Baza nie potrzebuje publicznego TCP proxy.

Railway aktualnie dokumentuje Dockerfile oraz ustawienia usługi w panelu. W tym repozytorium nie dodano przestarzałego pliku `railway.json`/`railway.toml`; jego ustawienia skonfiguruj w panelu.

## 3. Zmienne środowiskowe

Ustaw zmienne w panelu Railway dla usługi aplikacji. Połączenie bazy dodaj jako referencję do prywatnego `DATABASE_URL` usługi PostgreSQL, a nie publiczny adres TCP. Nazwy poniżej są używane przez kod lub build.

| Zmienna | Wymagana | Typ i etap | Skąd wziąć / uwagi |
| --- | --- | --- | --- |
| `DATABASE_URL` | Tak | Sekret, runtime i pre-deploy | Referencja do `DATABASE_URL` usługi PostgreSQL w tym samym projekcie. Używaj prywatnego hosta Railway. |
| `CLERK_SECRET_KEY` | Tak | Sekret, runtime | Clerk Dashboard → produkcyjna instancja → API keys. Tylko `sk_live_...`; nigdy nie umieszczaj w `VITE_*`. |
| `CLERK_PUBLISHABLE_KEY` | Tak | Publiczna konfiguracja, runtime backendu | Clerk Production API keys (`pk_live_...`). |
| `CLERK_ISSUER` | Tak | Publiczny adres issuer, runtime backendu | Dokładny issuer JWT z ustawień Clerk Production, jako HTTPS URL. Ten sam host jest używany w CSP. |
| `CLERK_AUTHORIZED_PARTIES` | Tak | Publiczne originy, runtime backendu | Dokładny origin aplikacji, np. `https://homeops.twojadomena.pl`, bez ścieżki. Nie dodawaj wildcardów. |
| `CLERK_JWT_AUDIENCE` | Nie | Publiczna wartość, runtime backendu | Dodaj tylko wtedy, gdy rzeczywisty token sesji ma skonfigurowane `aud`; wpisz dokładną wartość lub wartości oddzielone przecinkiem. |
| `CLERK_BOOTSTRAP_EMAILS` | Tylko pierwsze konto właściciela | Dane osobowe, runtime backendu | Dokładny, zweryfikowany e-mail osoby, która ma utworzyć pierwsze gospodarstwo. Po utworzeniu pierwszego właściciela usuń tę zmienną i wykonaj redeploy. Nie wpisuj tu zaproszonych użytkowników. |
| `FRONTEND_ORIGINS` | Zwykle nie | Publiczny origin, runtime backendu | Lista originów CORS oddzielona przecinkami. Dla jednego frontendu pod tym samym originem nie jest potrzebna. Jeśli ustawiasz, użyj dokładnego HTTPS originu. |
| `FRONTEND_ORIGIN` | Tak dla zaproszeń | Publiczny origin, runtime backendu | Dokładny HTTPS origin używany w linkach zaproszeń, bez końcowego ukośnika. Bez tej zmiennej tworzenie zaproszeń zwraca błąd konfiguracji. |
| `VAPID_PUBLIC_KEY` | Dla Web Push | Publiczny klucz, runtime backendu | Para wygenerowana dla tej aplikacji. Publiczny klucz można też odczytać z API. |
| `VAPID_PRIVATE_KEY` | Dla Web Push | **Sekret**, runtime backendu | Prywatna część tej samej pary. Zapisz tylko jako sekret Railway. |
| `VAPID_SUBJECT` | Dla Web Push | Kontakt, runtime backendu | Prawdziwy `mailto:` albo HTTPS URL osoby/serwisu odpowiedzialnego za dostawę. Nie używaj przykładowego adresu. |
| `VITE_CLERK_PUBLISHABLE_KEY` | Tak | Publiczna konfiguracja, **build frontendu** | Ten sam `pk_live_...` z Clerk Production. Dockerfile przyjmuje go jako build argument; pojawi się w bundlu, bo jest kluczem publicznym. |
| `VITE_API_URL` | Nie | Publiczna konfiguracja, build frontendu | Zostaw `/api`, czyli domyślną wartość obrazu. API i frontend będą pod jednym originem. |
| `VITE_ALLOWED_REDIRECT_ORIGINS` | Nie | Publiczne originy, build frontendu | Opcjonalna, rozdzielona przecinkami lista originów logowania Clerk. Przy pojedynczej domenie można pominąć; frontend używa wtedy bieżącego originu. |
| `VITE_USE_MOCK_API` | Nie | Flaga builda | Pozostaw `false`. Docker build przerwie się, jeśli ustawisz `true`. |
| `PORT` | Nie ustawiaj ręcznie | Runtime | Railway ustawia dynamicznie; aplikacja nasłuchuje na `0.0.0.0:$PORT`. |
| `NODE_ENV` | Nie ustawiaj ręcznie | Runtime | Obraz ustawia `production`. Włącza prefiks `/api`, statyczny frontend, produkcyjne CSP/HSTS i limit wejściowy dla API. |

Zmienne `HOMEOPS_LAN_HOST`, `HOMEOPS_HTTPS_CERT` i `HOMEOPS_HTTPS_KEY` służą wyłącznie do lokalnych skryptów developerskich i nie są zmiennymi produkcyjnymi.

### Clerk i Google OAuth

1. W Clerk utwórz/wybierz osobną instancję Production. Klucze `pk_live_` i `sk_live_` nie mogą pochodzić z developmentu.
2. Włącz tryb Invite-only w Clerk. HomeOps dodatkowo ogranicza tworzenie tożsamości do zaproszeń gospodarstwa; bootstrap służy wyłącznie pierwszemu właścicielowi.
3. Ustaw produkcyjną domenę w Clerk i skopiuj wartości issuer oraz allowed parties z faktycznej konfiguracji. Nie zgaduj audience.
4. Dla Google OAuth utwórz własny OAuth Client w Google Cloud. Skopiuj dokładny `Authorized redirect URI` pokazany przez Clerk. Dodaj origin aplikacji jako dozwolone źródło JavaScript. Ustaw zgodny status publikacji/zgody ekranu OAuth dla realnych użytkowników.
5. W Railway ustaw trzy wymagane klucze/issuer/authorized parties z produkcyjnej instancji. Testowa instancja Clerk może służyć wyłącznie do środowiska testowego, które ma osobne dane i konta.

## 4. Pierwsze wdrożenie i bootstrap właściciela

1. Dodaj wszystkie produkcyjne zmienne poza `CLERK_BOOTSTRAP_EMAILS` albo ustaw ją tylko na e-mail pierwszego właściciela.
2. Przed podpięciem prawdziwych danych sprawdź w logach builda, że Docker użył obu lockfile i zbudował obraz. Nie umieszczaj sekretów w logach ani argumentach poleceń.
3. Pierwsze wdrożenie wykonuje addytywne migracje przez pre-deploy. Jeśli migracja nie powiedzie się, Railway powinien zatrzymać rollout. Nie uruchamiaj `prisma migrate dev`, `prisma db push` ani resetu bazy.
4. Po udanym healthcheck otwórz publiczny HTTPS URL i sprawdź `/health`, stronę zadań, logowanie Clerk oraz API. W `/health` nie powinny być zwracane dane bazy ani sekrety.
5. Zaloguj się kontem bootstrap. Utwórz pierwsze gospodarstwo i zaproś drugą osobę z poziomu HomeOps. Sprawdź logowanie drugiej osoby i izolację gospodarstwa.
6. Usuń `CLERK_BOOTSTRAP_EMAILS` w panelu i wykonaj redeploy. Potwierdź, że kolejny nowy użytkownik musi przejść istniejący proces zaproszenia.
7. Włącz i sprawdź PWA na publicznym HTTPS. Localhost nie zastępuje testu na domenie produkcyjnej.

## 5. Backup, odtworzenie i rollback

- Ustaw odpowiedni plan kopii zapasowych PostgreSQL w Railway. Dostępność harmonogramu zależy od planu; sprawdź jego stan w panelu, nie zakładaj, że backupy cykliczne są włączone.
- Przed większą migracją pobierz dodatkowy dump PostgreSQL w formacie custom (`pg_dump --format=custom`) do zaszyfrowanej lokalizacji poza repozytorium i zweryfikuj go przez `pg_restore --list`. Ogranicz dostęp do pliku.
- Okresowo wykonaj próbę restore do osobnej, pustej bazy testowej i sprawdź aplikację na kopii. Nie ćwicz odtwarzania na jedynej bazie produkcyjnej.
- Rollback obrazu: wybierz poprzedni udany deployment w Railway. Rollback kodu nie cofa schematu. Migracje muszą pozostać addytywne i zgodne wstecz z poprzednią aplikacją; nie usuwaj kolumn/tabel używanych przez poprzedni build.
- Jeśli dane trzeba odtworzyć, najpierw zatrzymaj ruch, przygotuj odrębną czystą bazę docelową i potwierdź plan odtworzenia. Nie wykonuj `pg_restore --clean` na bazie produkcyjnej bez osobnej procedury zatwierdzonej przez właściciela danych.
- Nie zmieniaj ani nie usuwaj historii już zastosowanych migracji. Stosuj wyłącznie repozytoryjny workflow Prisma 8.

## 6. Redeploy i diagnostyka

Po zmianie kodu wypchnij commit na skonfigurowany branch. Railway wykona build obrazu, pre-deploy migrację, rollout i healthcheck. Po zmianie zmiennych sprawdź, czy dana zmienna jest runtime czy build-time: zmiana `VITE_CLERK_PUBLISHABLE_KEY` wymaga nowego buildu.

Sprawdź kolejno: logi builda, pre-deploy, logi startu procesu, status `/health`, domenę/DNS i certyfikat, ustawienia Clerk, a następnie kontrolne żądanie API. Nie publikuj tokenów z DevTools ani pełnych connection stringów w zgłoszeniach.

## 7. Koszt i limity

Obecna dokumentacja Railway opisuje Free jako $0 z kredytem do $5 miesięcznie i limitami na usługę; po wyczerpaniu kredytu usługi mogą się zatrzymać. Hobby kosztuje $5 miesięcznie i zawiera $5 użycia, a dalsze użycie jest doliczane. CPU, RAM, transfer, storage i baza działają stale, więc jeden mały serwis nie oznacza zerowego rachunku. Darmowy plan może usypiać bezczynne usługi, a okresowe odpytywanie workera może utrzymywać aplikację aktywną. Osobna usługa PostgreSQL również zużywa zasoby.

Przed włączeniem ruchu ustaw w Railway Workspace Usage powiadomienie e-mail oraz twardy limit wydatków. Twardy limit zatrzymuje workloady po osiągnięciu kwoty. Zacznij od niskiego limitu, ale pamiętaj, że limit może wyłączyć aplikację i bazę na resztę cyklu. Po tygodniu normalnego użytkowania przejrzyj rzeczywiste wykresy CPU, RAM, storage i egress. Nie zakładaj, że kredyt Free wystarczy dla usługi pracującej 24/7.

## 8. Test lokalnego obrazu produkcyjnego

Docker build wymaga publicznego klucza Clerk dla buildu; użyj testowego klucza publicznego tylko do lokalnej weryfikacji. Nie podawaj `CLERK_SECRET_KEY` jako build argumentu. Podczas testu uruchom kontener wyłącznie z izolowaną bazą testową, nie z `homeops_dev`:

```powershell
docker build --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_test_twoj_testowy_klucz_publiczny -t homeops:release-check .
docker run --rm -p 3000:3000 --env-file "$env:TEMP\homeops-test.env" homeops:release-check
```

Przed uruchomieniem utwórz wskazany plik poza repozytorium i wpisz do niego testowe `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `CLERK_ISSUER`, `CLERK_AUTHORIZED_PARTIES` oraz opcjonalne testowe wartości VAPID. Plik powinien wskazywać izolowaną bazę i osobne testowe dane Clerk/VAPID. Zweryfikuj `/health`, stronę zadań (SPA), brakujący asset (404), błędny `/api/...` (odpowiedź API, nie HTML), `/manifest.webmanifest`, `/sw.js`, nagłówki CSP/HSTS, logowanie testowe i graceful shutdown. Do sprawdzenia migracji uruchom dokładnie `npm run db:migrate -- --db "$DATABASE_URL"` w katalogu backend z testowym `DATABASE_URL`. Nie podłączaj kontenera do developerskiej bazy.

## Oficjalne źródła

- [Railway: Dockerfiles](https://docs.railway.com/builds/dockerfiles)
- [Railway: Pre-deploy Command](https://docs.railway.com/deployments/pre-deploy-command)
- [Railway: Regions](https://docs.railway.com/deployments/regions)
- [Railway: Cost Control](https://docs.railway.com/pricing/cost-control)
- [Railway: Free plan](https://docs.railway.com/pricing/free-plan)
- [Railway: Understanding your bill](https://docs.railway.com/pricing/understanding-your-bill)
- [Railway: PostgreSQL volume backups](https://docs.railway.com/volumes/backups)
- [Clerk: Production deployment](https://clerk.com/docs/guides/development/deployment/production)
- [Clerk: Google OAuth](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google)
- [Clerk: CSP](https://clerk.com/docs/guides/secure/best-practices/csp-headers)
