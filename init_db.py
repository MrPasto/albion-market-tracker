"""
init_db.py — создание и наполнение базы данных Albion Market Tracker.

Запуск локально:  python init_db.py
Запуск в Docker:  выполняется автоматически при старте контейнера.

Путь к базе берётся из переменной окружения DATABASE_URL,
как и в server.py. Это гарантирует, что оба скрипта работают с одной базой.
"""

import sqlite3
import bcrypt
import os
from dotenv import load_dotenv

# Загружаем переменные окружения из .env (для локального запуска)
load_dotenv()

# Путь к базе — тот же, что в server.py
DB_PATH = os.getenv("DATABASE_URL", "./albion.db")

# Базовые предметы: (имя, категория, стартовая цена для T4 без зачарования)
BASE_ITEMS = [
    ("CLOTH",      "resource", 200),
    ("ORE",        "resource", 350),
    ("MAIN_SWORD", "weapon",   15000),
]

# Уровни и зачарования, которые переберём в цикле
TIERS = [4, 5, 6, 7, 8]
ENCHANTS = [0, 1, 2, 3, 4]

# Города с коэффициентами цены (для генерации ордеров)
CITY_MULTIPLIERS = {
    "Лимхёрст": 0.90,
    "Бриджуотч": 0.95,
    "Тетфорд": 1.00,
    "Форт Стерлинг": 1.05,
    "Мартлок": 1.15,
}


def create_tables(cursor):
    """Создаёт четыре таблицы. IF NOT EXISTS — чтобы повторный запуск не падал."""

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            username      TEXT    NOT NULL UNIQUE,
            password_hash TEXT    NOT NULL,
            age           INTEGER NOT NULL,
            gender        TEXT    NOT NULL,
            has_premium   INTEGER NOT NULL DEFAULT 0,
            token         TEXT    UNIQUE
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS items (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            name     TEXT    NOT NULL,
            tier     INTEGER NOT NULL,
            enchant  INTEGER NOT NULL,
            category TEXT    NOT NULL,
            price    INTEGER NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS watchlist (
            id       INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id  INTEGER NOT NULL,
            item_id  INTEGER NOT NULL,
            added_at TEXT    NOT NULL DEFAULT (datetime('now')),
            UNIQUE(user_id, item_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS orders (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            item_id    INTEGER NOT NULL,
            city       TEXT    NOT NULL,
            order_type TEXT    NOT NULL,
            price      INTEGER NOT NULL,
            quantity   INTEGER NOT NULL,
            FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
        )
    """)


def generate_items():
    """Формирует список предметов: 3 базовых × 5 тиров × 5 зачарований = 75."""
    items = []
    for base_name, category, base_price in BASE_ITEMS:
        for tier in TIERS:
            for enchant in ENCHANTS:
                tier_multiplier = tier - 3
                enchant_multiplier = 1 + enchant * 0.5
                price = round(base_price * tier_multiplier * enchant_multiplier)

                full_name = f"T{tier}_{base_name}"
                if enchant > 0:
                    full_name += f"@{enchant}"

                items.append((full_name, tier, enchant, category, price))
    return items


def generate_orders(items):
    """Генерирует ордера для каждого предмета в каждом городе."""
    orders = []
    for item in items:
        item_id, name, tier, enchant, category, base_price = item

        for city, multiplier in CITY_MULTIPLIERS.items():
            sell_price = round(base_price * multiplier * (1 + enchant * 0.05))
            buy_price = round(sell_price * 0.95)
            sell_qty = 5 + (item_id * 3) % 20
            buy_qty = 3 + (item_id * 7) % 15

            orders.append((item_id, city, "sell", sell_price, sell_qty))
            orders.append((item_id, city, "buy", buy_price, buy_qty))
    return orders


def hash_password(plain_password):
    """Превращает пароль в необратимый хеш через bcrypt."""
    salted = bcrypt.gensalt()
    hashed = bcrypt.hashpw(plain_password.encode("utf-8"), salted)
    return hashed.decode("utf-8")


def main():
    # Создаём папку для базы, если её нет (важно для Docker)
    db_dir = os.path.dirname(DB_PATH)
    if db_dir:
        os.makedirs(db_dir, exist_ok=True)

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("PRAGMA foreign_keys = ON")

    create_tables(cursor)

    # Проверяем, есть ли уже предметы в базе — защита от дубликатов при перезапуске
    cursor.execute("SELECT COUNT(*) FROM items")
    items_count = cursor.fetchone()[0]

    if items_count == 0:
        print("База данных пустая. Заполняем...")
        items = generate_items()
        cursor.executemany(
            "INSERT INTO items (name, tier, enchant, category, price) VALUES (?, ?, ?, ?, ?)",
            items,
        )

        cursor.execute("SELECT id, name, tier, enchant, category, price FROM items")
        items_with_ids = cursor.fetchall()
        orders = generate_orders(items_with_ids)
        cursor.executemany(
            "INSERT INTO orders (item_id, city, order_type, price, quantity) VALUES (?, ?, ?, ?, ?)",
            orders,
        )
        print(f"   Добавлено {len(items)} предметов и {len(orders)} ордеров")
    else:
        print(f"База уже содержит {items_count} предметов. Пропускаем заполнение.")

    # Тестовый пользователь (INSERT OR IGNORE защищает от дубликатов)
    password_hash = hash_password("test1234")
    cursor.execute(
        "INSERT OR IGNORE INTO users (username, password_hash, age, gender, has_premium) "
        "VALUES (?, ?, ?, ?, ?)",
        ("admin", password_hash, 20, "male", 1),
    )

    conn.commit()

    # Отчёт
    cursor.execute("SELECT COUNT(*) FROM items")
    print(f"   Таблица items:     {cursor.fetchone()[0]} записей")
    cursor.execute("SELECT COUNT(*) FROM orders")
    print(f"   Таблица orders:    {cursor.fetchone()[0]} записей")
    cursor.execute("SELECT COUNT(*) FROM users")
    print(f"   Таблица users:     {cursor.fetchone()[0]} записей")
    print(f"   База лежит в:      {DB_PATH}")

    conn.close()


if __name__ == "__main__":
    main()