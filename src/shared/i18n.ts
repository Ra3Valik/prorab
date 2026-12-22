import type { Store } from './types'

export type Language = 'ru' | 'en'

/** Ключ это русский текст, значение английский. Тип Key не даёт использовать строку без перевода. */
const en = {
  // Окно и список
  'Свернуть': 'Minimize',
  'Вернуть размер': 'Restore',
  'Развернуть': 'Maximize',
  'Закрыть': 'Close',
  'Читаю список проектов…': 'Loading projects…',
  'Папки': 'Folders',
  'Все': 'All',
  'Изменить папку': 'Edit folder',
  'Новая папка': 'New folder',
  'Подключения': 'Connections',
  'Добавить проект': 'Add project',
  'Эта папка уже добавлена: {name}': 'This folder is already added: {name}',
  'Пока пусто': 'Nothing here yet',
  'Укажите папку проекта на диске. Prorab определит стек, найдёт README и git, а в самой папке ничего не изменит.':
    'Choose a project folder. Prorab detects the stack and finds the README and git without changing anything in the folder.',
  'Проекты из WSL лежат в \\\\wsl.localhost, их можно добавить так же.':
    'WSL projects live under \\\\wsl.localhost and can be added the same way.',
  'Взять из GitHub или GitLab': 'Get from GitHub or GitLab',
  'Проекты': 'Projects',
  'Поиск': 'Search',
  'Поиск по проектам': 'Search projects',
  'Теги': 'Tags',
  'запущен': 'running',
  'Ничего не нашлось. Измените поиск или снимите тег.': 'Nothing found. Change the search or clear the tag.',
  'В этой папке нет проектов.': 'No projects in this folder.',
  'выбор': 'select',
  'поиск': 'search',
  'новый': 'new',

  'Настройки': 'Settings',
  'Язык': 'Language',
  'Стандартные папки и теги тоже переведутся, свои останутся как есть.':
    'The default folders and tags are translated too. Your own stay as they are.',

  'Закрепить': 'Pin',
  'Открепить': 'Unpin',
  'Закрепить {name}': 'Pin {name}',
  'Открепить {name}': 'Unpin {name}',
  'Закрепить в этой папке': 'Pin in this folder',

  // Страница проекта
  'Останавливаю…': 'Stopping…',
  'Остановить контейнеры ({count})': 'Stop containers ({count})',
  'Не удалось остановить контейнеры': 'Could not stop the containers',
  'О проекте': 'Project',
  'Что делает проект и для кого он.': 'What the project does and who it is for.',
  'Стек': 'Stack',
  'Установка': 'Installation',
  'Что нужно установить и какие команды выполнить.': 'What to install and which commands to run.',
  'Запуск': 'Run',
  'Как запустить проект локально.': 'How to run the project locally.',
  'Тесты': 'Tests',
  'Как проверить, что всё работает.': 'How to check that everything works.',
  'Подготовка': 'Setup',
  'Остальное': 'Other',
  'работает': 'running',
  'остановлено': 'stopped',
  'готово': 'done',
  'ошибка': 'failed',
  'ошибка, код {code}': 'failed, code {code}',
  'Вывод {command}': 'Output of {command}',
  'Жду вывод…': 'Waiting for output…',
  'Команда ничего не вывела.': 'The command printed nothing.',
  'проверяю…': 'checking…',
  'запускается…': 'starting…',
  'не запущен': 'not running',
  'запустить {name}': 'start {name}',
  'не установлен': 'not installed',
  'указать': 'set',
  'Локально': 'Local',
  ' или запустите проект, адрес найдётся сам': ' or run the project to detect it',
  'На сервере': 'Server',
  ', чтобы видеть, жив ли проект': ' to see whether the project is up',
  'Нужны': 'Needs',
  'На диске': 'Folder',
  'папка не найдена': 'folder not found',
  'указать другую': 'choose another',
  'Репозиторий': 'Repository',
  ', ветка {branch}': ', branch {branch}',
  'проверить доступ': 'check access',
  'Ветка': 'Branch',
  'Есть .env.example, но нет .env. Скопируйте файл и заполните значения, иначе проект может не запуститься.':
    'There is an .env.example but no .env. Copy the file and fill in the values, or the project may not start.',
  'Установить зависимости': 'Install dependencies',
  'Прервать установку': 'Cancel install',
  'Запустить': 'Run',
  'Остановить': 'Stop',
  'Прогнать тесты': 'Run tests',
  'Прервать тесты': 'Cancel tests',
  'Проверить, отвечает ли проект локально и на сервере': 'Check whether the project responds locally and on the server',
  'Проверить адреса': 'Check addresses',
  'Открыть бота': 'Open bot',
  'Открыть Mini App': 'Open Mini App',
  'Если Telegram пишет, что приложение не найдено, проверьте его короткое имя в BotFather':
    'If Telegram says the app is not found, check its short name in BotFather',
  'Все команды': 'All commands',
  'Добавить команду запуска': 'Add a run command',
  'Изменить': 'Edit',
  'Команды': 'Commands',
  'Остановить {command}': 'Stop {command}',
  'Запустить {command}': 'Run {command}',
  'Стоп': 'Stop',
  'Пуск': 'Run',
  'Добавить свою команду': 'Add your own command',
  'Запустите команду, и здесь появится её вывод.': 'Run a command to see its output here.',
  'Текст README': 'README text',
  'Отмена': 'Cancel',
  'Сохранить README': 'Save README',
  'README совсем короткий. Можно дополнить его разделами про установку и запуск.':
    'This README is very short. You can extend it with installation and usage sections.',
  'В проекте нет README. Можно начать с заготовки.': 'This project has no README. You can start from a draft.',
  'Дополнить README': 'Extend README',
  'Создать README': 'Create README',

  'Пайплайн на этом компьютере': 'Pipeline on this computer',
  'Прогнать пайплайн': 'Run pipeline',
  'Прервать пайплайн': 'Cancel pipeline',
  'Локально пропустим: {steps}': 'Skipped locally: {steps}',
  'Первый прогон пайплайна': 'First pipeline run',
  'Скачать и запустить': 'Download and run',
  'Prorab скачает с GitHub программу act (9 МБ), она выполняет GitHub Actions в Docker. При первом прогоне Docker загрузит образ Ubuntu, около 600 МБ.':
    'Prorab will download act (9 MB) from GitHub, a program that runs GitHub Actions in Docker. On the first run Docker pulls an Ubuntu image of about 600 MB.',
  'Выкатка, шаги с секретами и шаги с Docker не выполняются. Файлы из .gitignore, например .env, и ваши токены пайплайн не получит.':
    'Deployment, steps with secrets and steps with Docker are not run. The pipeline does not get your tokens or files listed in .gitignore, such as .env.',

  // Формы
  'Синий': 'Blue',
  'Зелёный': 'Green',
  'Красный': 'Red',
  'Жёлтый': 'Yellow',
  'Пурпурный': 'Magenta',
  'Бирюзовый': 'Cyan',
  'Нужен адрес вида localhost:3000 или example.com': 'Enter an address like localhost:3000 or example.com',
  'Новый проект': 'New project',
  'Изменить проект': 'Edit project',
  'Сохранить': 'Save',
  'Убрать из Prorab': 'Remove from Prorab',
  'Точно убрать? Файлы останутся на диске': 'Remove? The files stay on disk',
  'Название': 'Name',
  'Описание': 'Description',
  'Взять описание из README': 'Use the description from README',
  'Что это за проект': 'What kind of project is it',
  'свой тег': 'custom tag',
  'Свой тег': 'Custom tag',
  'Папка на диске': 'Folder on disk',
  'Выбрать другую': 'Choose another',
  '@my_bot или t.me/my_bot/app': '@my_bot or t.me/my_bot/app',
  'Нужно имя вида @my_bot или ссылка t.me/my_bot/app': 'Enter a name like @my_bot or a link like t.me/my_bot/app',
  'Обычный бот: @my_bot. Бот с Mini App: t.me/my_bot/app, где app это короткое имя приложения. Его показывает BotFather по команде /myapps.':
    'Regular bot: @my_bot. Bot with a Mini App: t.me/my_bot/app, where app is the short name shown by the /myapps command in BotFather.',
  'Локальный адрес': 'Local address',
  'Где отвечает сервер бота на этом компьютере. Можно не заполнять: после запуска Prorab возьмёт адрес из лога. Если бот работает без сервера (polling), оставьте пустым.':
    'Where the bot server responds on this computer. Optional: Prorab picks the address up from the log after a run. Leave it empty if the bot uses polling and has no server.',
  'Где проект открывается на этом компьютере. Можно не заполнять: после запуска Prorab возьмёт адрес из лога.':
    'Where the project opens on this computer. Optional: Prorab picks the address up from the log after a run.',
  'Адрес на сервере': 'Server address',
  'Публичный адрес, куда Telegram шлёт обновления или где лежит Mini App. По нему видно, жив ли бот на сервере.':
    'The public address where Telegram sends updates or where the Mini App is hosted. It shows whether the bot is up.',
  'Стейджинг или рабочий сайт: адрес, который открывается из интернета. По нему видно, жив ли проект.':
    'Staging or production: an address that opens from the internet. It shows whether the project is up.',
  'Что должно работать': 'Required programs',
  'Что должно работать до запуска': 'What must be running first',
  'Другая программа…': 'Another program…',
  'На странице проекта будет видно, запущены ли они, и появится кнопка запуска.':
    'The project page shows whether they are running and lets you start them.',
  'Папка в Prorab': 'Folder in Prorab',
  'Без папки': 'No folder',
  'Свои команды, по одной в строке': 'Your own commands, one per line',
  'Только если Prorab не нашёл нужную команду сам. Первая станет кнопкой «Запустить».':
    'Only if Prorab did not find the command you need. The first one becomes the Run button.',
  'Создать папку': 'Create folder',
  'Удалить папку': 'Delete folder',
  'Точно удалить? Проекты останутся': 'Delete? The projects stay',
  'Цвет': 'Color',
  'Первый запуск': 'First run',
  'Разрешить и запустить': 'Allow and run',
  'Prorab выполнит {command} в папке {path} с вашими правами. Разрешайте, только если доверяете коду. Для этого проекта вопрос больше не появится.':
    'Prorab will run {command} in {path} with your permissions. Allow this only if you trust the code. You will not be asked again for this project.',

  // Подключения
  'Аккаунты git': 'Git accounts',
  'Подключите GitHub или GitLab, чтобы выбирать репозитории из списка. Сами проекты без вас не добавятся.':
    'Connect GitHub or GitLab to pick repositories from a list. Nothing is added without you.',
  'Скрыть репозитории': 'Hide repositories',
  'Репозитории': 'Repositories',
  'Отключить': 'Disconnect',
  'Подключить аккаунт': 'Connect account',
  'Серверы': 'Servers',
  'Список из ~/.ssh/config. Проверка только входит на сервер и сразу выходит.':
    'Taken from ~/.ssh/config. A check only logs in and out again.',
  'Познакомиться': 'Review identity',
  'Проверить': 'Check',
  'Добавить сервер': 'Add server',
  'SSH-ключи': 'SSH keys',
  'Открытую часть ключа вставляют в настройки GitHub, GitLab или на сервер. Закрытую Prorab не читает.':
    'Paste the public part into GitHub, GitLab or your server. Prorab never reads the private part.',
  'Скопирован': 'Copied',
  'Копировать открытый': 'Copy public key',
  'Создать ключ': 'Create key',
  'Git на этом компьютере': 'Git on this computer',
  'Проверка делает пробный коммит во временной папке и пробует войти на сервер git с правом записи. В проекты и на сервер ничего не попадает.':
    'The check makes a test commit in a temporary folder and tries to log in to the git server with write access. Nothing is added to your projects or the server.',
  'Подпись коммитов: {name}': 'Commit identity: {name}',
  'Изменить подпись': 'Edit identity',
  'Имя': 'Name',
  'Почта': 'Email',
  'Действует для всех новых коммитов в этой системе. Если у проекта указана своя почта, останется она.':
    'Applies to all new commits on this system. A project with its own email keeps it.',
  'Неверная почта': 'Invalid email',
  'Неверное имя': 'Invalid name',
  'git сохранил не то, что вы ввели. Уберите необычные символы': 'git saved something different from what you entered. Remove unusual characters',
  'Проверить коммит и пуш': 'Test commit and push',
  'Проверяю…': 'Checking…',
  'git не найден': 'git not found',
  'коммиты от {user}, {email}': 'commits as {user}, {email}',
  'без имени': 'no name',
  'не указана почта для коммитов': 'no email set for commits',
  'Первое подключение': 'First connection',
  'Отпечаток верный, подключиться': 'The fingerprint matches, connect',
  'Сверьте отпечаток {name} с тем, что показывает хостинг. Если он не совпадает, подключаться нельзя.':
    'Compare the fingerprint of {name} with the one your hosting provider shows. If they differ, do not connect.',
  'Сервер не прислал отпечаток.': 'The server did not send a fingerprint.',
  'Загружаю репозитории…': 'Loading repositories…',
  'Найти репозиторий': 'Find a repository',
  'Клонирую…': 'Cloning…',
  'Клонировать': 'Clone',
  'Ничего не нашлось.': 'Nothing found.',
  'Репозиториев нет.': 'No repositories.',
  'Подключить': 'Connect',
  'Сервис': 'Service',
  'Адрес': 'Address',
  'Заполняйте, только если сервер свой, например git.example.com.': 'Only for a self-hosted server, for example git.example.com.',
  'Токен доступа': 'Access token',
  'Нужно право repo. Токен шифруется и остаётся только на этом компьютере.':
    'Requires the repo scope. The token is encrypted and stays on this computer.',
  'Нужны права read_api и read_repository. Токен шифруется и остаётся только на этом компьютере.':
    'Requires the read_api and read_repository scopes. The token is encrypted and stays on this computer.',
  'Создать токен на {site}': 'Create a token on {site}',
  'Новый сервер': 'New server',
  'Короткое имя латиницей. Его же можно писать в терминале: ssh my-vps.': 'A short name. It also works in a terminal: ssh my-vps.',
  'Пользователь': 'User',
  'Порт': 'Port',
  'Ключ': 'Key',
  'По умолчанию': 'Default',
  'Сервер допишется в ~/.ssh/config, прежний файл сохранится рядом.':
    'The server is appended to ~/.ssh/config, and the previous file is kept next to it.',
  'Новый SSH-ключ': 'New SSH key',
  'Создать и скопировать': 'Create and copy',
  'Имя файла': 'File name',
  'Ключ появится в ~/.ssh без пароля, открытая часть сразу окажется в буфере обмена.':
    'The key is created in ~/.ssh without a passphrase, and its public part is copied to the clipboard.',

  // Связи
  'Связи': 'Links',
  'Схема связей': 'Link diagram',
  'Группы': 'Groups',
  'Соберите связанные проекты в группу, например все части одной экосистемы. Prorab найдёт, кто от кого зависит, и нарисует схему.':
    'Put related projects into a group, for example all parts of one ecosystem. Prorab finds what depends on what and draws a diagram.',
  'Создать группу': 'Create group',
  'Новая группа': 'New group',
  'Изменить группу': 'Edit group',
  'Удалить группу': 'Delete group',
  'Найти по коду': 'Find in code',
  'Разобрать с Claude': 'Analyze with Claude',
  'Разбираю проекты. С Claude это может занять пару минут, окно можно не закрывать и работать дальше.':
    'Analyzing projects. With Claude this can take a couple of minutes, keep the window open and carry on working.',
  'Связей по коду не видно. Попробуйте разобрать с Claude: он читает README и сопоставляет описания.':
    'No links found in code. Try analyzing with Claude: it reads the READMEs and compares descriptions.',
  'найдено по коду': 'found in code',
  'предположил Claude': 'suggested by Claude',
  'Стрелка идёт к тому, от кого проект зависит.': 'Arrows point to what a project depends on.',
  'Без связей с другими проектами: {names}': 'No links to other projects: {names}',
  'Показать внешние системы ({count})': 'Show external systems ({count})',
  'Скрыть внешние системы': 'Hide external systems',
  'Все связи': 'All links',
  'Открыть проект': 'Open project',
  'Отправить': 'Send',
  'Prorab передаст в ваш Claude Code названия и стек проектов, начало README и ARCHITECTURE.md, имена переменных из .env.example и compose, адреса серверов из них и списки пакетов.':
    'Prorab passes to your Claude Code the project names and stack, the beginning of README and ARCHITECTURE.md, variable names from .env.example and compose, server addresses from them, and package lists.',
  'Код, файлы .env и значения переменных не передаются. Запрос расходует лимит вашей подписки Claude.':
    'Code, .env files and variable values are not passed. The request counts towards your Claude plan limits.',
  'Выберите хотя бы два проекта': 'Choose at least two projects',
  'Новые проекты с диска': 'New projects from disk',
  'Положить новые в папку': 'Put the new ones in folder',
  'Добавить проекты с диска…': 'Add projects from disk…',
  'Папка, где лежат проекты': 'Folder that contains the projects',
  'Claude Code не найден. Установите его и войдите в аккаунт: claude.com/claude-code':
    'Claude Code was not found. Install it and log in: claude.com/claude-code',
  'Claude не ответил': 'Claude did not respond',
  'Claude ответил не в том виде. Попробуйте ещё раз': 'Claude answered in an unexpected format. Try again',

  // Данные по умолчанию
  'Рабочие': 'Work',
  'Личные': 'Personal',
  'приложение': 'app',
  'сайт': 'site',
  'бот': 'bot',
  'библиотека': 'library',

  // Системная часть
  'вызывает другой workflow': 'calls another workflow',
  'нужна Windows или macOS': 'needs Windows or macOS',
  'выкатка': 'deployment',
  'Для этой системы нет готовой программы act': 'There is no act build for this system',
  'Не удалось скачать act. Проверьте интернет и попробуйте ещё раз': 'Could not download act. Check your connection and try again',
  'Скачанный файл act повреждён или подменён, он не сохранён': 'The downloaded act file is damaged or was tampered with, so it was not saved',
  'Не удалось распаковать act': 'Could not unpack act',
  'Неверный формат данных': 'Invalid data format',
  'Проект не найден': 'Project not found',
  'Такой адрес открыть нельзя': 'This address cannot be opened',
  'Файл с проектами повреждён': 'The projects file is damaged',
  'Prorab начал с пустого списка. Старый файл сохранён:\n{file}': 'Prorab started with an empty list. The old file is kept here:\n{file}',
  'Папка проекта': 'Project folder',
  'неверный адрес': 'invalid address',
  'отвечает, {status}, {ms} мс': 'up, {status}, {ms} ms',
  'отвечает, сертификат не доверенный': 'up, untrusted certificate',
  'ошибка сервера, {status}': 'server error, {status}',
  'не отвечает': 'not responding',
  'Сначала разрешите запуск команд для этого проекта': 'Allow running commands for this project first',
  'Такой команды в проекте больше нет': 'This command is no longer in the project',
  'Программа': 'Program',
  'Программы': 'Programs',
  'Программа не найдена. Возможно, она не установлена или перемещена': 'Program not found. It may have been moved or not installed',
  'Куда клонировать': 'Clone into',
  'Клонировать сюда': 'Clone here',
  'Неизвестный тип аккаунта': 'Unknown account type',
  'Это не похоже на токен': 'This does not look like a token',
  'Система не даёт зашифровать токен, сохранять его открытым нельзя': 'The system cannot encrypt the token, so it was not saved',
  'Аккаунт не найден': 'Account not found',
  'Не удалось расшифровать токен. Подключите аккаунт заново': 'Could not decrypt the token. Connect the account again',
  'Неверный адрес сервера': 'Invalid server address',
  'Нужен адрес с https, иначе токен можно перехватить': 'Use an https address, otherwise the token can be intercepted',
  '{host} не отвечает': '{host} is not responding',
  'Токен не подошёл: неверный, отозван или истёк': 'The token was rejected: it is wrong, revoked or expired',
  'Токену не хватает прав': 'The token lacks the required permissions',
  '{host} ответил ошибкой {status}': '{host} returned error {status}',
  'По этому адресу не похоже на GitHub или GitLab': 'This address does not look like GitHub or GitLab',
  'Репозиторий с другого сервера': 'The repository is on another server',
  'Неподходящее имя репозитория': 'Unsupported repository name',
  'Папка {path} уже есть. Добавьте её как локальный проект': 'The folder {path} already exists. Add it as a local project',
  'Не удалось клонировать': 'Could not clone',
  'доступ есть': 'access works',
  'git не доверяет папке: у неё другой владелец': 'git does not trust this folder: it has a different owner',
  'git-сервер ещё не знаком этой системе': 'this system does not know the git server yet',
  'нет доступа': 'no access',
  'проверить не удалось': 'could not check',
  'Эта система': 'This system',
  'Такой системы нет': 'There is no such system',
  'Пробный коммит': 'Test commit',
  'Пуш в {name}': 'Push to {name}',
  'проходит': 'works',
  'SSH-ключ не подошёл: он не добавлен на сервер git или не указан в ~/.ssh/config этой системы':
    'SSH key rejected: it is not added to the git server or not set in ~/.ssh/config on this system',
  'нет сохранённого входа на сервер git': 'no saved login for the git server',
  'в проекте ещё нет коммитов': 'the project has no commits yet',
  'система не ответила вовремя': 'the system did not respond in time',
  'В названии можно использовать латинские буквы, цифры, точку и дефис': 'Use only Latin letters, digits, dots and hyphens in the name',
  'Неверное имя пользователя': 'Invalid user name',
  'Порт должен быть от 1 до 65535': 'The port must be between 1 and 65535',
  'Неверное имя ключа': 'Invalid key name',
  'Сервер с таким названием уже есть': 'A server with this name already exists',
  'вход работает': 'login works',
  'ключ принят': 'key accepted',
  'ключ сервера изменился, возможна подмена': 'the server key has changed, it may be an impostor',
  'сервер ещё не знаком': 'unknown server',
  'ключ не принят или защищён паролем': 'the key was rejected or needs a passphrase',
  'адрес не найден': 'address not found',
  'не удалось подключиться': 'could not connect',
  'Такого сервера нет в ~/.ssh/config': 'There is no such server in ~/.ssh/config',
  'Ключ с таким именем уже есть': 'A key with this name already exists',
  'Не удалось создать ключ': 'Could not create the key',
} as const

export type Key = keyof typeof en

let language: Language = 'ru'
export const setLanguage = (value: Language) => void (language = value)
export const getLanguage = () => language
export const languageOf = (locale: string): Language => (/^(ru|be|uk|kk)\b/i.test(locale) ? 'ru' : 'en')

export function tr(key: Key, values: Record<string, string | number> = {}): string {
  const text: string = language === 'en' ? en[key] : key
  return text.replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole))
}

/** Тег ставится на языке интерфейса, а язык могли сменить, поэтому проверяем оба варианта */
export const isBotProject = (tags: string[]) => tags.includes('бот') || tags.includes('bot')
export const translations = en

/** Меняет язык вместе со стандартными папками и тегами. Свои названия не трогает. */
export function switchLanguage(store: Store, to: Language): Store {
  const translate = (text: string, keys: Key[]) => {
    const key = keys.find((k) => k === text || en[k] === text)
    return key ? (to === 'en' ? en[key] : key) : text
  }
  return {
    ...store,
    language: to,
    folders: store.folders.map((f) => ({ ...f, name: translate(f.name, ['Рабочие', 'Личные']) })),
    projects: store.projects.map((p) => ({
      ...p,
      tags: [...new Set(p.tags.map((t) => translate(t, ['приложение', 'сайт', 'бот', 'библиотека'])))],
    })),
  }
}
