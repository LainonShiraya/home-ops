# Przegląd bezpieczeństwa zależności npm

Stan po aktualizacjach etapu 6A, 30 grudnia 2026 r.

## Wyniki

- Frontend: `npm audit` zgłasza 13 podatności moderate i żadnych high/critical; `npm audit --omit=dev` nie zgłasza podatności.
- Backend: `npm audit` zgłasza 3 low, 7 moderate i 2 high; oba high są w narzędziach developerskich. `npm audit --omit=dev` nie zgłasza podatności.
- High/critical dotyczące runtime, React Router, Vite, Nest Express, body-parser, Multer, proxy-addr i source-map-js zostały usunięte.

## Odłożone findingi

### `tar@7.5.24` — backend toolchain, high

Pakiet jest zależnością developerskiego toolchainu Prisma przez `@mapbox/node-pre-gyp@2.0.3`, który deklaruje `tar: ^7.4.0`. Audyt zgłasza poprawkę dopiero poza linią tar 7; rejestr nie udostępnia nowszej wersji tar 7, a przejście na tar 8 wymaga zmiany majorowej grafu narzędzi. Nie wymuszono niezgodnego override’u. Do ponownego sprawdzenia przy aktualizacji toolchainu Prisma w etapie 7.

### `tmp@0.0.33` — backend toolchain, high

Pakiet jest zależnością developerską przez `@nestjs/mau@0.2.6` → `inquirer@8.2.6` → `external-editor@3.1.0`; ostatni pakiet deklaruje `tmp: ^0.0.33`. Poprawiona wersja `tmp` jest poza tym zakresem, a npm nie wskazuje kompatybilnej poprawki. Sugestia audytu wymagałaby majorowego downgrade’u `@nestjs/mau`, więc nie zastosowano jej automatycznie. Do ponownego sprawdzenia po aktualizacji rodziców w etapie 7.

### `glob` / Workbox — frontend, moderate

`vite-plugin-pwa@2.0.0` i `workbox-build@7.4.1` są aktualnymi wersjami publikowanymi w rejestrze npm. Workbox deklaruje `glob: ^11.0.1`, natomiast poprawka audytowanej podatności glob wymaga wersji 13.x. Taki override wykracza poza deklarowany major Workbox; downgrade’u pluginu nie wykonano. Ponownie ocenić przy wydaniu nowej wersji Workbox albo vite-plugin-pwa z bezpiecznym zakresem glob.

## Weryfikacja

Wersje poprawionych zależności, zgodność peer dependencies, buildy, linty i testy sprawdzono na branchu `feature/pwa`. Audyty wykonano osobno dla katalogów głównego i `backend/`, także z `--omit=dev`.
