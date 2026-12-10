# Тестирование HomePlan OS

## Требования

- Node.js 24.x и npm.
- Playwright Test `1.65.2` закреплён в `package-lock.json`; приложение не получает runtime-зависимостей.
- Playwright использует соответствующий закреплённой версии Chromium `159.0.8154.6`.

## Установка и запуск

```sh
npm ci
npx playwright install chromium
npm test
npm run check
```

`npm test` запускает Node Test Runner и Playwright. Playwright конфигурация поднимает локальный HTTP-сервер на `127.0.0.1:4173` и не подключается к уже работающему серверу на том же порту; браузерные тесты используют изолированные контексты и только синтетические данные. В CI включён `forbidOnly`. Для отчёта браузерных тестов: `npm run test:browser:report`.

Если стандартный домашний каталог npm/Playwright недоступен, используйте временные каталоги (это также применялось в текущей Cloud-среде):

```sh
npm_config_cache=/tmp/homeplan-npm-cache npm ci
PLAYWRIGHT_BROWSERS_PATH=/tmp/homeplan-playwright npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH=/tmp/homeplan-playwright npm test
```

В текущем окружении штатно установленный браузер Playwright запускался как Chromium `159.0.8154.6`. Обнаруженный системный Chromium — `156.0.8078.79`. Альтернативный запуск допустим явно:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium npm test
```

Версия фактического браузера печатается в выводе browser suite. Результаты на системном Chromium следует обозначать как альтернативные, отдельно от штатного Chromium Playwright. CI на GitHub Actions устанавливает и использует штатный браузер командой `npx playwright install --with-deps chromium`.

## Ожидаемые воспроизведения дефектов

Классификатор `tests/classification.mjs` и reporter `tests/classification-reporter.mjs` используют четыре состояния: PASS, EXPECTED FAIL, UNEXPECTED PASS и UNEXPECTED FAIL. В expected failure переводит только подтверждённое наблюдение конкретного HP-дефекта. Тайм-аут, неполная операция, ошибка фикстуры или исключение до подтверждения дают UNEXPECTED FAIL. Если известный HP-дефект больше не воспроизводится, reporter выдаёт UNEXPECTED PASS. Любой неожиданный исход завершает Playwright suite ошибкой. Unit-тесты проверяют все четыре состояния, тайм-аут и результат процесса reporter.

После подтверждённого исправления HP-дефекта удалите условный expected-failure marker, сохранив требования как обычный PASS. Для HP-020 используется локальный тестовый маршрут с управляемой остановкой после записи медиа; production-файл не модифицируется на диске. Два валидных синтетических PNG сравниваются по точным байтам. Persistent profile и IndexedDB изолированы; profile manager закрывает контексты и удаляет каталог через `finally`, включая ошибки запуска и падения assertions. Ошибки очистки не заменяют первопричину теста.

Импортные сценарии ждут непустое сообщение в `#toast`, которое приложение показывает при завершении импорта или обработке ошибки. Фиксированной паузы нет. Отсутствие сигнала завершения (включая зависшую операцию) завершает проверку тайм-аутом и считается UNEXPECTED FAIL.

## Базовый состав исходника

Проверяемый baseline v1.3.0: `915134abcc35313ee383a869f998803ff34c597a`. На исходном коммите присутствовали `.gitignore`, `README.md`, `index.html`, `manifest.webmanifest`, `sw.js` и `icons/{apple-touch-icon.png,favicon-32.png,favicon.svg,homeplan.svg,icon-192.png,icon-512.png,icon-maskable-512.png}`. Тесты и документация не входят в список кешируемой оболочки `sw.js`.

## Ограничения

Playwright на Chromium подтверждает поведение эмулируемого браузера на localhost, а не физического Android/iOS/Windows. Проверки камер, установки в системный интерфейс и реального аварийного завершения устройства не являются физическими приёмочными испытаниями.
