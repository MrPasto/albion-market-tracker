Albion Market Tracker

## Описание

Веб-приложение для отслеживания цен на предметы в игре Albion Online. Позволяет:
- Искать предметы по названию, тиру и зачарованию
- Находить арбитражные связки (купить дешевле — продать дороже)
- Отслеживать движение рынка
- Добавлять предметы в избранное (watchlist)
- Смотреть актуальную цену золота через внешний API

## Технологии

| Слой | Технологии |
|---|---|
| Frontend | HTML5, CSS3, Bootstrap 5, JavaScript (fetch API) |
| Backend | Python 3.11, FastAPI |
| База данных | SQLite (4 таблицы) |
| Контейнеризация | Docker |
| Хостинг | Render.com |
| Внешний API | Albion Online Data Project (цена золота) |

## Структура базы данных

### Таблица `users` — учётные записи
|     Поле      |          Тип         |      Описание       |
|---------------|----------------------|---------------------|
| id            | INTEGER PRIMARY KEY  | Уникальный ID       |
| username      | TEXT UNIQUE NOT NULL | Логин               |
| password_hash | TEXT NOT NULL        | Хеш пароля (bcrypt) |
| age           | INTEGER NOT NULL     | Возраст             |
| gender        | TEXT NOT NULL        | Пол                 |
| has_premium   | INTEGER DEFAULT 0    | Премиум (0/1)       |
| token         | TEXT UNIQUE          | Токен авторизации   |

### Таблица `items` — каталог предметов (75 записей)
|   Поле    |        Тип          |         Описание           |
|-----------|---------------------|----------------------------|
| id        | INTEGER PRIMARY KEY | Уникальный ID              |
| name      | TEXT NOT NULL       | Название (T8_MAIN_SWORD@2) |
| tier      | INTEGER NOT NULL    | Тир (4-8)                  |
| enchant   | INTEGER NOT NULL    | Зачарование (0-4)          |
| category  | TEXT NOT NULL       | Категория                  |
| price     | INTEGER NOT NULL    | Базовая цена в серебре     |

### Таблица `orders` — ордера в городах (750 записей)
|     Поле   |        Тип          |    Описание      |
|------------|---------------------|------------------|
| id         | INTEGER PRIMARY KEY | Уникальный ID    |
| item_id    | INTEGER FK → items  | Предмет          |
| city       | TEXT NOT NULL       | Город            |
| order_type | TEXT NOT NULL       | 'sell' или 'buy' |
| price      | INTEGER NOT NULL    | Цена             |
| quantity   | INTEGER NOT NULL    | Количество       |

### Таблица `watchlist` — избранное пользователя
|   Поле   |          Тип          |      Описание      |
|----------|-----------------------|--------------------|
| id       | INTEGER PRIMARY KEY   | Уникальный ID      |
| user_id  | INTEGER FK → users    | Владелец           |
| item_id  | INTEGER FK → items    | Предмет            |
| added_at | TEXT DEFAULT datetime | Время добавления   |

**Связи:**
- `watchlist.user_id` → `users.id` (один пользователь — много записей)
- `watchlist.item_id` → `items.id` (один предмет — в watchlist у многих)
- `orders.item_id` → `items.id` (один предмет — много ордеров в разных городах)

## Запуск локально (без Docker)

1. Установи Python 3.9+
2. Установи зависимости:
   ```bash
   pip install -r requirements.txt
3. Создай базу данных:
   ```bash
	python init_db.py
5. Запусти сервер:
   ```bash
	uvicorn server:app --reload --port 8001
7. Открой в браузере:
	```bash
   http://localhost:8001/

## Запуск через Docker
1. Установи Docker Desktop
2. Собери образ:
   ```bash
	docker build -t albion-tracker .
4. Запусти контейнер:
   ```bash
	docker run -p 8000:8000 -v albion_data:/app/data albion-tracker
6. Открой в браузере:
	```bash
   http://localhost:8000/

## Развёрнутое приложение
- Адрес: https://albion-market-tracker.onrender.com/
- Тестовая учётная запись:
- Логин: test1
- Пароль: 123456
- Статус: Премиум активен
## Что реализовано
- ПР 1: Страницы, оформление, навигация (HTML, CSS)
- ПР 2: Поведение, формы, внешний API (JavaScript, fetch)
- ПР 3: Сервер, база данных, вход по паролю (FastAPI, SQLite)
- ПР 4: Развёртывание (Docker, Render.com, HTTPS)
## Безопасность
- Пароли хранятся только как хеш bcrypt с солью
- Все SQL-запросы параметризованные (защита от инъекций)
- Проверка прав выполняется на сервере через Depends(get_current_user)
- Токены генерируются secrets.token_urlsafe(32)
