from fastapi import FastAPI, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import sqlite3
import bcrypt
import secrets
import os
from dotenv import load_dotenv
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

# Загружаем переменные окружения из .env файла
load_dotenv()
# Создаём схему безопасности
security = HTTPBearer()

# Запуск локально:  uvicorn server:app --reload --port 8001
# Запуск в Docker:  порт 8000 (задан в Dockerfile)
# Создаем "приложение" - это и есть сервер
app = FastAPI(title="Albion Market Tracker API")

# Настраиваем CORS (Cross-Origin Resource Sharing)
# Разрешение браузеру с другого адреса делать запросы к этому серверу.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Разрешаем запросы отовсюду
    allow_credentials=True,
    allow_methods=["*"],  # Разрешаем GET, POST, PUT, DELETE
    allow_headers=["*"],
)

# Путь к базе данных из переменной окружения
DB_PATH = os.getenv("DATABASE_URL", "/app/data/albion.db")


def get_db():
    """Вспомогательная функция для подключения к БД."""
    conn = sqlite3.connect(DB_PATH)
    # Позволяет обращаться к колонкам по имени, а не по индексу
    conn.row_factory = sqlite3.Row
    return conn


# ОБРАБОТЧИК 1: Получить ВСЕ предметы
@app.get("/api/items")
def list_items():
    """Возвращает список всех предметов из базы данных."""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT id, name, tier, enchant, category, price FROM items ORDER BY tier DESC, price DESC")
    # Превращаем строки базы данных в список словарей (JSON)
    items = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return items

# ОБРАБОТЧИК: ПОИСК ПРЕДМЕТА ПО ИМЕНИ, ТИРУ И ЗАЧАРОВАНИЮ
@app.get("/api/items/search")
def search_item(name: str, tier: int, enchant: int = 0):
    """
    Ищет предмет в таблице items по подстроке имени, тиру и зачарованию.
    Возвращает данные предмета + цены по городам.
    """
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT id, name, tier, enchant, category, price FROM items "
        "WHERE name LIKE ? AND tier = ? AND enchant = ?",
        (f"%{name.upper()}%", tier, enchant)
    )
    row = cursor.fetchone()
    conn.close()

    if row is None:
        raise HTTPException(
            status_code=404,
            detail=f"Предмет «{name}» T{tier}@{enchant} не найден в базе"
        )

    item = dict(row)

    # Цены по городам считаем на сервере из базовой цены предмета.
    # Пока это детерминированная формула; позже заменим на таблицу orders.
    cities = [
        ("Лимхёрст", 1.00),
        ("Бриджуотч", 1.03),
        ("Тетфорд", 1.07),
        ("Форт Стерлинг", 0.96),
        ("Мартлок", 1.11),
    ]
    sell_orders = [
        {"city": c, "price": round(item["price"] * m), "quantity": 3 + (i * 2) % 15}
        for i, (c, m) in enumerate(cities)
    ]
    buy_orders = [
        {"city": c, "price": round(item["price"] * m * 0.92), "quantity": 5 + (i * 3) % 12}
        for i, (c, m) in enumerate(cities)
    ]

    return {
        "item": item,
        "sell_orders": sell_orders,
        "buy_orders": buy_orders,
    }

# ОБРАБОТЧИК 2: Получить ОДИН предмет по ID
@app.get("/api/items/{item_id}")
def get_item(item_id: int):
    """Возвращает один предмет по его уникальному ID."""
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM items WHERE id = ?", (item_id,))
    row = cursor.fetchone()
    conn.close()
    if row is None:
        # Если предмет не найден, возвращаем ошибку 404
        raise HTTPException(status_code=404, detail="Предмет не найден")
    return dict(row)

# МОДЕЛИ ДАННЫХ (Pydantic)
class RegisterRequest(BaseModel):
    """Данные для регистрации."""
    username: str
    password: str
    age: int
    gender: str
    has_premium: bool = False  # По умолчанию премиума нет


class LoginRequest(BaseModel):
    """Данные для входа."""
    username: str
    password: str

# ОБРАБОТЧИК 3: РЕГИСТРАЦИЯ
@app.post("/api/register")
def register_user(request: RegisterRequest):
    """
    Создаёт нового пользователя.
    Пароль хешируется через bcrypt перед сохранением.
    """
    conn = get_db()
    cursor = conn.cursor()

    # Проверяем, нет ли уже такого пользователя
    cursor.execute("SELECT id FROM users WHERE username = ?", (request.username,))
    if cursor.fetchone() is not None:
        conn.close()
        raise HTTPException(status_code=400, detail="Пользователь с таким именем уже существует")

    # Хешируем пароль
    salt = bcrypt.gensalt()
    password_hash = bcrypt.hashpw(request.password.encode("utf-8"), salt).decode("utf-8")

    # Вставляем пользователя в базу (параметризованный запрос!)
    cursor.execute(
        """
        INSERT INTO users (username, password_hash, age, gender, has_premium)
        VALUES (?, ?, ?, ?, ?)
        """,
        (request.username, password_hash, request.age, request.gender, int(request.has_premium))
    )

    conn.commit()
    user_id = cursor.lastrowid  # Получаем ID созданного пользователя
    conn.close()

    return {"message": "Регистрация успешна", "user_id": user_id, "username": request.username}

# ОБРАБОТЧИК 4: ВХОД
@app.post("/api/login")
def login_user(request: LoginRequest):
    """
    Проверяет логин и пароль. Если всё верно — генерирует токен и возвращает данные пользователя.
    """
    conn = get_db()
    cursor = conn.cursor()
    # Ищем пользователя по логину
    cursor.execute(
        "SELECT id, username, password_hash, age, gender, has_premium FROM users WHERE username = ?",
        (request.username,)
    )
    user = cursor.fetchone()

    if user is None:
        conn.close()
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")
    # Проверяем пароль: хешируем введённый и сравниваем с хешем из базы
    password_bytes = request.password.encode("utf-8")
    stored_hash = user["password_hash"].encode("utf-8")
    if not bcrypt.checkpw(password_bytes, stored_hash):
        conn.close()
        raise HTTPException(status_code=401, detail="Неверный логин или пароль")

    # Генерируем случайный токен
    token = secrets.token_urlsafe(32)  # 32 байта = 43 символа

    # Сохраняем токен в базе
    cursor.execute(
        "UPDATE users SET token = ? WHERE id = ?",
        (token, user["id"])
    )
    conn.commit()
    conn.close()
    # Возвращаем данные пользователя (без пароля!)
    return {
        "message": "Вход успешен",
        "user_id": user["id"],
        "username": user["username"],
        "age": user["age"],
        "gender": user["gender"],
        "has_premium": bool(user["has_premium"]),
        "token": token  # Возвращаем токен клиенту
    }

# ПРОВЕРКА ТОКЕНА
def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    """
    Извлекает токен из заголовка Authorization и возвращает данные пользователя.
    """
    token = credentials.credentials  # FastAPI сам извлечёт токен после "Bearer"

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT id, username, age, gender, has_premium FROM users WHERE token = ?",
        (token,)
    )
    user = cursor.fetchone()
    conn.close()

    if user is None:
        raise HTTPException(status_code=401, detail="Недействительный токен")

    return dict(user)

# ОБРАБОТЧИК 5: ПОЛУЧИТЬ WATCHLIST
@app.get("/api/watchlist")
def get_watchlist(user: dict = Depends(get_current_user)):
    """
    Возвращает список отслеживаемых предметов для текущего пользователя.
    Требует токен в заголовке Authorization.
    """
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute("""
        SELECT items.id, items.name, items.tier, items.enchant, items.category, items.price
        FROM watchlist
        JOIN items ON watchlist.item_id = items.id
        WHERE watchlist.user_id = ?
        ORDER BY watchlist.added_at DESC
    """, (user["id"],))

    items = [dict(row) for row in cursor.fetchall()]
    conn.close()

    return {"user_id": user["id"], "username": user["username"], "items": items}

# МОДЕЛЬ ДЛЯ ДОБАВЛЕНИЯ В WATCHLIST
class WatchlistAddRequest(BaseModel):
    """Данные для добавления предмета в watchlist."""
    item_id: int

# ОБРАБОТЧИК 6: ДОБАВИТЬ В WATCHLIST
@app.post("/api/watchlist/add")
def add_to_watchlist(request: WatchlistAddRequest, user: dict = Depends(get_current_user)):
    """
    Добавляет предмет в список отслеживания текущего пользователя.
    """
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute("SELECT id FROM items WHERE id = ?", (request.item_id,))
    if cursor.fetchone() is None:
        conn.close()
        raise HTTPException(status_code=404, detail="Предмет не найден")

    cursor.execute(
        "SELECT id FROM watchlist WHERE user_id = ? AND item_id = ?",
        (user["id"], request.item_id)
    )
    if cursor.fetchone() is not None:
        conn.close()
        raise HTTPException(status_code=400, detail="Предмет уже в списке отслеживания")

    cursor.execute(
        "INSERT INTO watchlist (user_id, item_id) VALUES (?, ?)",
        (user["id"], request.item_id)
    )
    conn.commit()
    conn.close()

    return {"message": "Предмет добавлен в список отслеживания", "item_id": request.item_id}

# ОБРАБОТЧИК 7: УДАЛИТЬ ИЗ WATCHLIST
@app.delete("/api/watchlist/remove/{item_id}")
def remove_from_watchlist(item_id: int, user: dict = Depends(get_current_user)):
    """
    Удаляет предмет из списка отслеживания текущего пользователя.
    """
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute(
        "DELETE FROM watchlist WHERE user_id = ? AND item_id = ?",
        (user["id"], item_id)
    )

    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Предмет не найден в списке отслеживания")

    conn.commit()
    conn.close()

    return {"message": "Предмет удалён из списка отслеживания", "item_id": item_id}

# ОБРАБОТЧИК 8: ПОЛУЧИТЬ ДАННЫЕ ТЕКУЩЕГО ПОЛЬЗОВАТЕЛЯ
@app.get("/api/me")
def get_current_user_profile(user: dict = Depends(get_current_user)):
    """
    Возвращает профиль текущего пользователя по токену.
    Статус премиума берётся из базы, а не из localStorage.
    """
    return {
        "user_id": user["id"],
        "username": user["username"],
        "age": user["age"],
        "gender": user["gender"],
        "has_premium": bool(user["has_premium"])
    }

# ОБРАБОТЧИК 9: АРБИТРАЖНЫЕ СВЯЗКИ
@app.get("/api/flips")
def get_flips(user: dict = Depends(get_current_user)):
    """
    Находит арбитражные связки: купить в городе А дешевле, продать в городе Б дороже.
    Ищет разницу между ценами ПРОДАЖИ в разных городах.
    """
    conn = get_db()
    cursor = conn.cursor()

    has_premium = bool(user["has_premium"])
    sales_tax_rate = 0.04 if has_premium else 0.08
    setup_fee_rate = 0.015 if has_premium else 0.025

    # Для каждого предмета находим минимальную и максимальную цену продажи
    cursor.execute("""
        SELECT 
            i.id, i.name, i.tier, i.enchant, i.category,
            MIN(o.price) as min_price,
            MAX(o.price) as max_price
        FROM items i
        JOIN orders o ON i.id = o.item_id
        WHERE o.order_type = 'sell'
        GROUP BY i.id
        HAVING min_price < max_price
    """)

    flips = []
    for row in cursor.fetchall():
        item_id, name, tier, enchant, category, min_price, max_price = row

        # Прибыль = разница цен - налог на продажу - комиссия размещения
        # Налог и комиссия считаются от цены продажи (max_price)
        price_diff = max_price - min_price
        sales_tax = round(max_price * sales_tax_rate)
        setup_fee = round(max_price * setup_fee_rate)
        profit = price_diff - sales_tax - setup_fee

        if profit > 0:
            # Находим города для min и max цен
            cursor.execute(
                "SELECT city FROM orders WHERE item_id = ? AND order_type = 'sell' AND price = ?",
                (item_id, min_price)
            )
            buy_city = cursor.fetchone()[0]

            cursor.execute(
                "SELECT city FROM orders WHERE item_id = ? AND order_type = 'sell' AND price = ?",
                (item_id, max_price)
            )
            sell_city = cursor.fetchone()[0]

            flips.append({
                "item_id": item_id,
                "name": name,
                "tier": tier,
                "enchant": enchant,
                "category": category,
                "buy_city": buy_city,
                "buy_price": min_price,
                "sell_city": sell_city,
                "sell_price": max_price,
                "sales_tax": sales_tax,
                "setup_fee": setup_fee,
                "profit": profit,
                "has_premium": has_premium
            })

    flips.sort(key=lambda x: x["profit"], reverse=True)
    conn.close()

    return {"flips": flips[:20], "has_premium": has_premium}

# ОБРАБОТЧИК 10: ДВИЖЕНИЕ РЫНКА
@app.get("/api/movers")
def get_movers():
    """
    Возвращает предметы с наибольшим изменением цены.
    Симулирует "цену 3 дня назад" как price * 0.85 (падение) или * 1.15 (рост).
    """
    conn = get_db()
    cursor = conn.cursor()

    cursor.execute("""
        SELECT id, name, tier, enchant, category, price FROM items
        ORDER BY RANDOM()
        LIMIT 15
    """)

    movers = []
    for row in cursor.fetchall():
        item_id, name, tier, enchant, category, current_price = row

        # Симуляция исторической цены (детерминированно по ID)
        change_factor = 0.85 + (item_id % 30) / 100  # от 0.85 до 1.15
        old_price = round(current_price / change_factor)
        change_percent = round((current_price - old_price) / old_price * 100, 1)

        movers.append({
            "item_id": item_id,
            "name": name,
            "tier": tier,
            "enchant": enchant,
            "category": category,
            "current_price": current_price,
            "old_price": old_price,
            "change_percent": change_percent
        })

    # Сортируем по абсолютному изменению (сначала самые большие скачки)
    movers.sort(key=lambda x: abs(x["change_percent"]), reverse=True)
    conn.close()

    return {"movers": movers}


# =======================
# ОБРАБОТЧИК: ЦЕНА ЗОЛОТА
# =======================
gold_cache = {"data": None, "cached_at": 0}


@app.get("/api/gold")
def get_gold_price():
    """
    Сервер делает запрос к API Альбиона через библиотеку requests.
    Кэширует ответ на 5 минут.
    """
    import requests as req_lib
    import time

    # Проверяем кэш
    if gold_cache["data"] and (time.time() - gold_cache["cached_at"]) < 300:
        return gold_cache["data"]

    try:
        response = req_lib.get(
            "https://www.albion-online-data.com/api/v2/stats/gold",
            headers={'User-Agent': 'AlbionTracker/1.0'},
            timeout=(5, 10)  # (timeout на подключение, timeout на чтение)
        )

        # Если статус не 200 — выбрасываем исключение
        response.raise_for_status()

        data = response.json()

        if isinstance(data, list) and len(data) > 0:
            latest = data[-1]
            result = {
                "price": latest["price"],
                "timestamp": latest["timestamp"]
            }

            # Сохраняем в кэш
            gold_cache["data"] = result
            gold_cache["cached_at"] = time.time()

            return result
        else:
            raise HTTPException(
                status_code=502,
                detail="Неожиданный формат ответа от API Альбиона"
            )

    except req_lib.exceptions.HTTPError as e:
        if e.response.status_code == 429:
            # Rate limit — отдаём кэш, если есть
            if gold_cache["data"]:
                return gold_cache["data"]
            raise HTTPException(
                status_code=502,
                detail="API Альбиона временно недоступен (слишком много запросов). Попробуйте позже."
            )
        raise HTTPException(
            status_code=502,
            detail=f"HTTP ошибка от API Альбиона: {e.response.status_code}"
        )
    except req_lib.exceptions.ConnectionError:
        if gold_cache["data"]:
            return gold_cache["data"]
        raise HTTPException(
            status_code=502,
            detail="Не удалось подключиться к API Альбиона"
        )
    except req_lib.exceptions.Timeout:
        if gold_cache["data"]:
            return gold_cache["data"]
        raise HTTPException(
            status_code=502,
            detail="Таймаут при запросе к API Альбиона"
        )
    except req_lib.exceptions.JSONDecodeError:
        raise HTTPException(
            status_code=502,
            detail="API вернул некорректный JSON"
        )
    except Exception as e:
        if gold_cache["data"]:
            return gold_cache["data"]
        raise HTTPException(
            status_code=502,
            detail=f"Ошибка обработки данных: {str(e)}"
        )

# ==========================================
# РАЗДАЧА СТАТИЧЕСКИХ ФАЙЛОВ (HTML, CSS, JS)
# ==========================================
# Монтируем папку static по пути /static
app.mount("/static", StaticFiles(directory="static"), name="static")

# Главная страница
@app.get("/")
def serve_index():
    return FileResponse("templates/index.html")

# Остальные HTML-страницы
@app.get("/{page_name}")
def serve_page(page_name: str):
    # Разрешаем только .html файлы — защита от произвольного чтения файлов
    if not page_name.endswith(".html"):
        raise HTTPException(status_code=404, detail="Страница не найдена")
    file_path = os.path.join("templates", page_name)
    if not os.path.isfile(file_path):
        raise HTTPException(status_code=404, detail="Страница не найдена")
    return FileResponse(file_path)

# если запускать через python server.py
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8001)