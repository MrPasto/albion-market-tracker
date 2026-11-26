// ==========================================
// КОНСТАНТЫ И СОСТОЯНИЕ ПРИЛОЖЕНИЯ
// ==========================================
const API_BASE = '';

// Глобальное состояние для сортировки таблицы Movers.
// Храним данные здесь, чтобы сортировать их без повторного запроса к серверу.
let moversData = [];
let moversSortField = 'change_percent';
let moversSortAsc = false;

// ==========================================
// ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ (БЕЗОПАСНОСТЬ И СЕТЬ)
// ==========================================
function getToken() {
    return localStorage.getItem('token');
}

function logout() {
    // Очищаем все следы сессии при выходе или истечении токена
    localStorage.removeItem('token');
    localStorage.removeItem('username');
    localStorage.removeItem('user_id');
    localStorage.removeItem('has_premium');
    localStorage.removeItem('hasPremium'); // Очистка старого ключа для совместимости
    window.location.href = 'index.html';
}

// Обёртка над fetch для защищенных запросов.
// Централизует добавление токена и обработку ошибок авторизации.
async function authFetch(url, options = {}) {
    const token = getToken();
    if (!token) {
        throw new Error('Пользователь не авторизован');
    }

    // Формируем заголовки: указываем тип данных и Bearer-токен
    const headers = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        ...options.headers // Позволяет переопределять заголовки при необходимости
    };

    const response = await fetch(url, { ...options, headers });

    // Если сервер вернул 401, значит токен недействителен или истек.
    // Автоматически разлогиниваем пользователя (защита от "зависшей" сессии).
    if (response.status === 401) {
        logout();
        throw new Error('Сессия истекла. Пожалуйста, войдите снова.');
    }

    // Универсальная обработка ошибок сервера (400, 404, 500 и т.д.)
    if (!response.ok) {
        // .catch() защищает от падения, если сервер вернул не JSON (например, HTML страницу ошибки)
        const errorData = await response.json().catch(() => ({ detail: 'Ошибка сервера' }));
        throw new Error(errorData.detail || `Ошибка ${response.status}`);
    }

    return response.json();
}

// ==========================================
// 1. АВТОРИЗАЦИЯ И ДИНАМИЧЕСКОЕ МЕНЮ
// ==========================================
function updateNavMenu() {
    const navMenu = document.getElementById('navMenu');
    if (!navMenu) return; // Guard clause: если элемента нет, выходим (защита от ошибок на разных страницах)

    const token = getToken();
    const username = localStorage.getItem('username');

    // Принцип DRY (Don't Repeat Yourself): общие ссылки вынесены в переменную
    const commonLinks = `
        <li class="nav-item"><a class="nav-link" href="index.html">Главная</a></li>
        <li class="nav-item"><a class="nav-link" href="search.html">Поиск</a></li>
        <li class="nav-item"><a class="nav-link" href="movers.html">Движение рынка</a></li>
        <li class="nav-item"><a class="nav-link" href="flips.html">Арбитраж</a></li>
    `;

    if (token && username) {
        // Меню для авторизованного пользователя
        navMenu.innerHTML = `
            ${commonLinks}
            <li class="nav-item"><a class="nav-link" href="watchlist.html">Избранное</a></li>
            <li class="nav-item"><a class="nav-link" href="settings.html">Настройки</a></li>
            <li class="nav-item"><span class="nav-link text-warning">Привет, ${username}!</span></li>
            <li class="nav-item"><a class="nav-link" href="#" id="logoutBtn">Выйти</a></li>
        `;
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn) {
            logoutBtn.addEventListener('click', (e) => {
                e.preventDefault(); // Отменяем стандартный переход по ссылке #
                logout();
            });
        }
    } else {
        // Меню для гостя
        navMenu.innerHTML = `
            ${commonLinks}
            <li class="nav-item"><a class="nav-link" href="watchlist.html">Избранное</a></li>
            <li class="nav-item"><a class="nav-link" href="settings.html">Настройки</a></li>
            <li class="nav-item"><a class="nav-link" href="login.html">Вход</a></li>
        `;
    }
}

function initAuthForms() {
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault(); // Предотвращаем перезагрузку страницы (SPA-поведение)
            const username = document.getElementById('loginUsername').value.trim();
            const password = document.getElementById('loginPassword').value;
            const errorBox = document.getElementById('loginError');

            // Клиентская валидация: не отправляем пустые запросы на сервер
            if (!username || !password) {
                errorBox.textContent = 'Заполните все поля.';
                errorBox.classList.remove('d-none');
                return;
            }
            errorBox.classList.add('d-none');

            try {
                const response = await fetch(`${API_BASE}/api/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username, password })
                });

                if (!response.ok) {
                    const errorData = await response.json();
                    throw new Error(errorData.detail || 'Ошибка входа');
                }

                const data = await response.json();
                // Сохраняем данные сессии. String() нужен, т.к. localStorage хранит только строки.
                localStorage.setItem('token', data.token);
                localStorage.setItem('username', data.username);
                localStorage.setItem('user_id', data.user_id);
                localStorage.setItem('has_premium', String(data.has_premium));

                window.location.href = 'index.html'; // Перенаправление после успешного входа
            } catch (error) {
                errorBox.textContent = error.message;
                errorBox.classList.remove('d-none');
            }
        });
    }

    if (registerForm) {
        registerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const username = document.getElementById('regUsername').value.trim();
            const password = document.getElementById('regPassword').value;
            const age = parseInt(document.getElementById('regAge').value);
            const gender = document.getElementById('regGender').value;
            const hasPremium = document.getElementById('regPremium').checked;
            const errorBox = document.getElementById('registerError');
            const successBox = document.getElementById('registerSuccess');

            // Валидация полей перед отправкой (требование ПР 2: "Проверка вводимых данных до отправки")
            let isValid = true;
            if (username.length < 3) { document.getElementById('regUsername').classList.add('is-invalid'); isValid = false; }
            else { document.getElementById('regUsername').classList.remove('is-invalid'); }

            if (password.length < 6) { document.getElementById('regPassword').classList.add('is-invalid'); isValid = false; }
            else { document.getElementById('regPassword').classList.remove('is-invalid'); }

            if (!age || age < 14 || age > 120) { document.getElementById('regAge').classList.add('is-invalid'); isValid = false; }
            else { document.getElementById('regAge').classList.remove('is-invalid'); }

            if (!gender) { document.getElementById('regGender').classList.add('is-invalid'); isValid = false; }
            else { document.getElementById('regGender').classList.remove('is-invalid'); }

            if (!isValid) return;

            errorBox.classList.add('d-none');
            successBox.classList.add('d-none');

            try {
                const response = await fetch(`${API_BASE}/api/register`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username, password, age, gender, has_premium: hasPremium })
                });

                if (!response.ok) {
                    const errorData = await response.json();
                    throw new Error(errorData.detail || 'Ошибка регистрации');
                }
                successBox.classList.remove('d-none');
                registerForm.reset(); // Очистка формы после успешной регистрации
            } catch (error) {
                errorBox.textContent = error.message;
                errorBox.classList.remove('d-none');
            }
        });
    }
}

// ==========================================
// 2. WATCHLIST (ИЗБРАННОЕ)
// ==========================================
async function loadWatchlist() {
    const authRequired = document.getElementById('authRequired');
    if (!authRequired) return; // Функция вызывается на всех страницах, но работает только на watchlist.html

    const loader = document.getElementById('watchlistLoader');
    const content = document.getElementById('watchlistContent');
    const grid = document.getElementById('watchlistGrid');
    const emptyMsg = document.getElementById('emptyWatchlist');
    const errorBox = document.getElementById('watchlistError');

    const token = getToken();
    if (!token) {
        authRequired.classList.remove('d-none');
        return;
    }

    // Управление состоянием UI: показываем загрузку, скрываем остальное
    authRequired.classList.add('d-none');
    loader.classList.remove('d-none');
    content.classList.add('d-none');
    errorBox.classList.add('d-none');

    try {
        const data = await authFetch(`${API_BASE}/api/watchlist`);
        loader.classList.add('d-none');
        content.classList.remove('d-none');

        if (data.items.length === 0) {
            emptyMsg.classList.remove('d-none');
            grid.innerHTML = '';
            return;
        }

        emptyMsg.classList.add('d-none');
        grid.innerHTML = '';

        // Динамическая генерация карточек из данных сервера
        data.items.forEach(item => {
            const card = `
                <div class="col-md-4 col-sm-6">
                    <div class="card h-100 shadow-sm">
                        <div class="card-body">
                            <h5 class="card-title">${item.name}</h5>
                            <p class="card-text text-muted mb-1">Тир: <strong>T${item.tier}</strong></p>
                            <p class="card-text text-muted mb-1">Зачарование: <strong>@${item.enchant}</strong></p>
                            <p class="card-text text-muted mb-3">Категория: <strong>${item.category}</strong></p>
                            <hr>
                            <div class="d-flex justify-content-between align-items-center">
                                <span class="text-muted">Цена:</span>
                                <span class="fs-5 fw-bold text-success">${item.price.toLocaleString('ru-RU')} серебра</span>
                            </div>
                        </div>
                        <div class="card-footer bg-transparent border-top-0">
                            <!-- data-item-id используется для передачи ID в функцию удаления -->
                            <button class="btn btn-outline-danger btn-sm w-100 remove-from-watchlist" data-item-id="${item.id}">
                                <i class="bi bi-trash"></i> Убрать из избранного
                            </button>
                        </div>
                    </div>
                </div>
            `;
            // insertAdjacentHTML быстрее и безопаснее, чем innerHTML +=, так как не пересоздает существующие элементы
            grid.insertAdjacentHTML('beforeend', card);
        });

        // Навешиваем обработчики на динамически созданные кнопки
        document.querySelectorAll('.remove-from-watchlist').forEach(btn => {
            btn.addEventListener('click', async () => {
                await removeFromWatchlist(btn.getAttribute('data-item-id'));
            });
        });
    } catch (error) {
        // Устойчивость (ПР 2): при ошибке сети показываем сообщение, а не "белый экран"
        loader.classList.add('d-none');
        errorBox.textContent = error.message;
        errorBox.classList.remove('d-none');
    }
}

async function removeFromWatchlist(itemId) {
    try {
        await authFetch(`${API_BASE}/api/watchlist/remove/${itemId}`, { method: 'DELETE' });
        await loadWatchlist(); // Перерисовываем список после успешного удаления
    } catch (error) {
        alert(error.message);
    }
}

async function addToWatchlist(itemId) {
    const token = getToken();
    if (!token) {
        alert('Войдите в аккаунт, чтобы добавлять предметы в избранное.');
        window.location.href = 'login.html';
        return;
    }
    try {
        await authFetch(`${API_BASE}/api/watchlist/add`, {
            method: 'POST',
            body: JSON.stringify({ item_id: itemId })
        });
        alert('Предмет добавлен в избранное!');
    } catch (error) {
        alert(error.message);
    }
}

// ==========================================
// 3. ПОИСК И МОДАЛЬНОЕ ОКНО
// ==========================================
function initSearchValidation() {
    const form = document.getElementById('searchForm');
    if (!form) return;

    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        const nameInput = document.getElementById('itemName');
        const nameValue = nameInput.value.trim();

        if (nameValue.length < 2) {
            nameInput.classList.add('is-invalid');
            return;
        }
        nameInput.classList.remove('is-invalid');

        // Преобразуем "T8" в число 8 для отправки на сервер
        const tier = parseInt(document.getElementById('itemTier').value.replace('T', ''), 10);
        const enchant = parseInt(document.getElementById('itemEnchant').value, 10);

        await searchAndShowItem(nameValue, tier, enchant);
    });

    // UX: убираем ошибку, как только пользователь начинает исправлять ввод
    const nameInput = document.getElementById('itemName');
    if (nameInput) {
        nameInput.addEventListener('input', function () {
            this.classList.remove('is-invalid');
        });
    }
}

async function searchAndShowItem(name, tier, enchant) {
    const loader = document.getElementById('searchLoader');
    const errorBox = document.getElementById('searchError');
    const modalElement = document.getElementById('itemDetailsModal');

    loader.classList.remove('d-none');
    errorBox.classList.add('d-none');

    try {
        // URLSearchParams автоматически кодирует специальные символы (пробелы, кириллицу)
        const params = new URLSearchParams({ name, tier, enchant });
        const response = await fetch(`${API_BASE}/api/items/search?${params}`);

        if (!response.ok) {
            const err = await response.json();
            throw new Error(err.detail || `Ошибка ${response.status}`);
        }

        const data = await response.json();
        loader.classList.add('d-none');

        renderItemModal(data.item, data.sell_orders, data.buy_orders);

        // getOrCreateInstance предотвращает создание дубликатов модальных окон (исправляет баг с "дерганьем")
        const modal = bootstrap.Modal.getOrCreateInstance(modalElement);
        modal.show();

    } catch (error) {
        loader.classList.add('d-none');
        errorBox.textContent = error.message;
        errorBox.classList.remove('d-none');
    }
}

function renderItemModal(item, sellOrders, buyOrders) {
    document.querySelector('#itemDetailsModal .modal-title').innerHTML = `<i class="bi bi-box-seam"></i> ${item.name}`;
    document.getElementById('itemCategory').textContent = item.category;
    document.getElementById('itemTierShown').textContent = `T${item.tier}`;
    document.getElementById('itemEnchantShown').textContent = `@${item.enchant}`;
    document.getElementById('itemBasePrice').textContent = item.price.toLocaleString('ru-RU');

    // Логика цветов для вкладки ПРОДАЖИ (мы покупаем): мин. цена = выгодно (зеленый), макс. цена = невыгодно (красный)
    const sellBody = document.querySelector('#sell-pane tbody');
    sellBody.innerHTML = '';
    const sellPrices = sellOrders.map(o => o.price);
    const minSell = Math.min(...sellPrices);
    const maxSell = Math.max(...sellPrices);

    sellOrders.forEach(order => {
        let cls = '';
        if (order.price === minSell) cls = 'text-success fw-bold';
        else if (order.price === maxSell) cls = 'text-danger fw-bold';
        sellBody.insertAdjacentHTML('beforeend', `
            <tr>
                <td>${order.city}</td>
                <td class="${cls}">${order.price.toLocaleString('ru-RU')}</td>
                <td>${order.quantity}</td>
            </tr>`);
    });

    // Логика цветов для вкладки ПОКУПКИ (мы продаем): макс. цена = выгодно (зеленый), мин. цена = невыгодно (красный)
    const buyBody = document.querySelector('#buy-pane tbody');
    buyBody.innerHTML = '';
    const buyPrices = buyOrders.map(o => o.price);
    const minBuy = Math.min(...buyPrices);
    const maxBuy = Math.max(...buyPrices);

    buyOrders.forEach(order => {
        let cls = '';
        if (order.price === maxBuy) cls = 'text-success fw-bold';
        else if (order.price === minBuy) cls = 'text-danger fw-bold';
        buyBody.insertAdjacentHTML('beforeend', `
            <tr>
                <td>${order.city}</td>
                <td class="${cls}">${order.price.toLocaleString('ru-RU')}</td>
                <td>${order.quantity}</td>
            </tr>`);
    });

    const watchBtn = document.getElementById('addToWatchlistBtn');
    watchBtn.onclick = () => addToWatchlist(item.id);
}

// ==========================================
// 4. НАСТРОЙКИ ПРЕМИУМА И ПРОФИЛЬ (БЕЗОПАСНОСТЬ)
// ==========================================
async function loadSettingsAndRecalculate() {
    const statusElement = document.getElementById('premiumStatus');
    if (!statusElement) return;

    let hasPremium = false;
    let username = null;
    const token = getToken();

    if (token) {
        try {
            // ВАЖНО: Статус премиума берется с сервера, а не из localStorage.
            // Это предотвращает подделку прав пользователем через DevTools (требование ПР 3).
            const me = await authFetch(`${API_BASE}/api/me`);
            hasPremium = me.has_premium;
            username = me.username;
            localStorage.setItem('has_premium', String(hasPremium));
        } catch (error) {
            console.warn('Не удалось получить статус премиума:', error.message);
            return;
        }
    }

    const salesTaxRate = hasPremium ? 0.04 : 0.08;
    const setupFeeRate = hasPremium ? 0.015 : 0.025;

    // Динамическое обновление UI в зависимости от статуса авторизации и премиума
    if (!token) {
        statusElement.innerHTML = '<i class="bi bi-exclamation-circle-fill text-secondary"></i> Вы не авторизованы. Расчёт по умолчанию: <strong>без премиума</strong> (налог 8%, комиссия 2.5%). <a href="login.html" class="alert-link">Войдите</a>.';
        statusElement.className = 'alert alert-secondary mb-4';
    } else if (hasPremium) {
        statusElement.innerHTML = `<i class="bi bi-check-circle-fill text-success"></i> <strong>${username}</strong>, у вас есть <strong>Премиум</strong>. Налог: <strong>4%</strong>, комиссия: <strong>1.5%</strong>`;
        statusElement.className = 'alert alert-success mb-4';
    } else {
        statusElement.innerHTML = `<i class="bi bi-x-circle-fill text-warning"></i> <strong>${username}</strong>, у вас <strong>нет Премиума</strong>. Налог: <strong>8%</strong>, комиссия: <strong>2.5%</strong>`;
        statusElement.className = 'alert alert-warning mb-4';
    }

    // Пересчет таблицы арбитража на основе актуальных ставок
    document.querySelectorAll('.profit-cell').forEach(cell => {
        const buyPrice = parseInt(cell.getAttribute('data-buy'), 10);
        const sellPrice = parseInt(cell.getAttribute('data-sell'), 10);
        const salesTax = Math.round(sellPrice * salesTaxRate);
        const setupFee = Math.round(sellPrice * setupFeeRate);
        const profit = sellPrice - buyPrice - salesTax - setupFee;

        const row = cell.parentElement;
        if (row.querySelector('.sales-tax')) row.querySelector('.sales-tax').textContent = salesTax.toLocaleString('ru-RU');
        if (row.querySelector('.setup-fee')) row.querySelector('.setup-fee').textContent = setupFee.toLocaleString('ru-RU');
        cell.textContent = profit.toLocaleString('ru-RU');

        // Цвет ячейки прибыли зависит от результата
        cell.className = profit > 0 ? 'profit-cell text-success fw-bold fs-5' : 'profit-cell text-danger fw-bold fs-5';
    });
}

async function loadProfile() {
    const notLoggedIn = document.getElementById('profileNotLoggedIn');
    if (!notLoggedIn) return;

    const loader = document.getElementById('profileLoader');
    const content = document.getElementById('profileContent');
    const errorBox = document.getElementById('profileError');
    const token = getToken();

    if (!token) {
        notLoggedIn.classList.remove('d-none');
        return;
    }

    loader.classList.remove('d-none');
    errorBox.classList.add('d-none');

    try {
        const me = await authFetch(`${API_BASE}/api/me`);
        loader.classList.add('d-none');
        content.classList.remove('d-none');

        document.getElementById('profileUsername').textContent = me.username;
        document.getElementById('profileAge').textContent = me.age;
        const genderMap = { 'male': 'Мужской', 'female': 'Женский', 'other': 'Другой' };
        document.getElementById('profileGender').textContent = genderMap[me.gender] || me.gender;

        const premiumBadge = me.has_premium
            ? '<span class="badge bg-success"><i class="bi bi-star-fill"></i> Активен</span>'
            : '<span class="badge bg-secondary"><i class="bi bi-star"></i> Не активен</span>';
        document.getElementById('profilePremium').innerHTML = premiumBadge;

    } catch (error) {
        loader.classList.add('d-none');
        errorBox.textContent = error.message;
        errorBox.classList.remove('d-none');
    }
}

// ==========================================
// 5. АРБИТРАЖ И ДВИЖЕНИЕ РЫНКА
// ==========================================
async function loadFlips() {
    const premiumStatus = document.getElementById('premiumStatus');
    if (!premiumStatus) return;

    const loader = document.getElementById('flipsLoader');
    const authRequired = document.getElementById('flipsAuthRequired');
    const content = document.getElementById('flipsContent');
    const tableBody = document.getElementById('flipsTableBody');
    const errorBox = document.getElementById('flipsError');
    const token = getToken();

    if (!token) {
        premiumStatus.classList.add('d-none');
        authRequired.classList.remove('d-none');
        return;
    }

    authRequired.classList.add('d-none');
    loader.classList.remove('d-none');
    content.classList.add('d-none');
    errorBox.classList.add('d-none');

    try {
        const data = await authFetch(`${API_BASE}/api/flips`);

        if (data.has_premium) {
            premiumStatus.innerHTML = '<i class="bi bi-check-circle-fill text-success"></i> У вас есть <strong>Премиум</strong>. Налог: <strong>4%</strong>, комиссия: <strong>1.5%</strong>';
            premiumStatus.className = 'alert alert-success mb-4';
        } else {
            premiumStatus.innerHTML = '<i class="bi bi-x-circle-fill text-warning"></i> У вас <strong>нет Премиума</strong>. Налог: <strong>8%</strong>, комиссия: <strong>2.5%</strong>';
            premiumStatus.className = 'alert alert-warning mb-4';
        }

        loader.classList.add('d-none');
        content.classList.remove('d-none');
        tableBody.innerHTML = '';

        if (data.flips.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Арбитражных связок не найдено</td></tr>';
            return;
        }

        // Заполнение таблицы данными из БД
        data.flips.forEach(flip => {
            const row = `
                <tr>
                    <td><strong>${flip.name}</strong><br><small class="text-muted">T${flip.tier}@${flip.enchant}</small></td>
                    <td>${flip.buy_city}</td>
                    <td>${flip.buy_price.toLocaleString('ru-RU')}</td>
                    <td>${flip.sell_city}</td>
                    <td>${flip.sell_price.toLocaleString('ru-RU')}</td>
                    <td class="text-danger">${flip.sales_tax.toLocaleString('ru-RU')}</td>
                    <td class="text-danger">${flip.setup_fee.toLocaleString('ru-RU')}</td>
                    <td class="text-success fw-bold">${flip.profit.toLocaleString('ru-RU')}</td>
                    <td><button class="btn btn-sm btn-outline-success add-to-watchlist-btn" data-item-id="${flip.item_id}"><i class="bi bi-star"></i></button></td>
                </tr>`;
            tableBody.insertAdjacentHTML('beforeend', row);
        });

        document.querySelectorAll('.add-to-watchlist-btn').forEach(btn => {
            btn.addEventListener('click', async () => await addToWatchlist(btn.getAttribute('data-item-id')));
        });
    } catch (error) {
        loader.classList.add('d-none');
        errorBox.textContent = error.message;
        errorBox.classList.remove('d-none');
    }
}

// Логика сортировки таблицы без перезагрузки страницы
function sortMovers(field) {
    if (moversSortField === field) {
        moversSortAsc = !moversSortAsc; // Инвертируем порядок при повторном клике
    } else {
        moversSortField = field;
        moversSortAsc = true; // Сбрасываем на возрастание при выборе новой колонки
    }

    moversData.sort((a, b) => {
        if (a[field] < b[field]) return moversSortAsc ? -1 : 1;
        if (a[field] > b[field]) return moversSortAsc ? 1 : -1;
        return 0;
    });
    renderMoversTable();
}

function renderMoversTable() {
    const tableBody = document.getElementById('moversTableBody');
    if (!tableBody) return;
    tableBody.innerHTML = '';

    moversData.forEach(mover => {
        const changeClass = mover.change_percent > 0 ? 'text-success' : 'text-danger';
        const changeSign = mover.change_percent > 0 ? '+' : '';
        const trendBadge = mover.change_percent > 0 ? '<span class="badge bg-success">Рост</span>' : '<span class="badge bg-danger">Падение</span>';

        const row = `
            <tr>
                <td><strong>${mover.name}</strong><br><small class="text-muted">T${mover.tier}@${mover.enchant}</small></td>
                <td>${mover.category}</td>
                <td>${mover.old_price.toLocaleString('ru-RU')}</td>
                <td>${mover.current_price.toLocaleString('ru-RU')}</td>
                <td class="${changeClass} fw-bold">${changeSign}${mover.change_percent}%</td>
                <td>${trendBadge}</td>
                <td><button class="btn btn-sm btn-outline-success add-to-watchlist-btn" data-item-id="${mover.item_id}"><i class="bi bi-star"></i></button></td>
            </tr>`;
        tableBody.insertAdjacentHTML('beforeend', row);
    });

    document.querySelectorAll('.add-to-watchlist-btn').forEach(btn => {
        btn.addEventListener('click', async () => await addToWatchlist(btn.getAttribute('data-item-id')));
    });

    // Визуальная индикация активной колонки сортировки
    document.querySelectorAll('.sortable').forEach(th => {
        th.classList.remove('active');
        if (th.dataset.sort === moversSortField) th.classList.add('active');
    });
}

async function loadMovers() {
    const loader = document.getElementById('moversLoader');
    if (!loader) return;

    const content = document.getElementById('moversContent');
    const errorBox = document.getElementById('moversError');

    loader.classList.remove('d-none');
    content.classList.add('d-none');
    errorBox.classList.add('d-none');

    try {
        const response = await fetch(`${API_BASE}/api/movers`);
        if (!response.ok) throw new Error(`Ошибка ${response.status}`);
        const data = await response.json();

        // Сохраняем данные в глобальную переменную для последующей сортировки
        moversData = data.movers;
        moversSortField = 'change_percent';
        moversSortAsc = false;

        loader.classList.add('d-none');
        content.classList.remove('d-none');
        renderMoversTable();

        // Навешиваем обработчики клика на заголовки таблицы
        document.querySelectorAll('.sortable').forEach(th => {
            th.addEventListener('click', () => sortMovers(th.dataset.sort));
        });
    } catch (error) {
        loader.classList.add('d-none');
        errorBox.textContent = error.message;
        errorBox.classList.remove('d-none');
    }
}

// ==========================================
// 6. ВНЕШНИЙ API (ЦЕНА ЗОЛОТА) — через серверный прокси
// ==========================================
function initGoldPriceFetch() {
    const loadBtn = document.getElementById('loadGoldPriceBtn');
    if (!loadBtn) return;

    const loader = document.getElementById('goldLoader');
    const errorBox = document.getElementById('goldError');
    const resultBox = document.getElementById('goldResult');

    loadBtn.addEventListener('click', async () => {
        loader.classList.remove('d-none');
        errorBox.classList.add('d-none');
        resultBox.classList.add('d-none');
        loadBtn.disabled = true;

        try {
            const response = await fetch(`${API_BASE}/api/gold`);

            if (!response.ok) {
                const err = await response.json().catch(() => ({}));
                throw new Error(err.detail || `Ошибка сервера: ${response.status}`);
            }

            const data = await response.json();

            const date = new Date(data.timestamp).toLocaleString('ru-RU');
            const price = data.price.toLocaleString('ru-RU');

            resultBox.innerHTML = `
                <div class="alert alert-warning">
                    <h5 class="alert-heading"><i class="bi bi-coin"></i> Цена золота в серебре</h5>
                    <hr>
                    <p class="mb-1"><strong>Текущая цена:</strong> <span class="fs-5 fw-bold">${price}</span> серебра</p>
                    <p class="mb-0 text-muted small">Обновлено: ${date}</p>
                </div>`;
            resultBox.classList.remove('d-none');
        } catch (error) {
            console.error('Gold API Error:', error);
            errorBox.textContent = `Не удалось загрузить цену золота: ${error.message}`;
            errorBox.classList.remove('d-none');
        } finally {
            loader.classList.add('d-none');
            loadBtn.disabled = false;
        }
    });
}

// ==========================================
// ЕДИНАЯ ТОЧКА ВХОДА
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
    // Вызываем все функции инициализации.
    // Каждая функция сама проверяет наличие нужных ей элементов через guard clause (if (!element) return),
    // поэтому безопасно вызывать их все на любой странице.
    updateNavMenu();
    initAuthForms();
    loadWatchlist();
    loadProfile();
    initSearchValidation();
    loadSettingsAndRecalculate();
    loadFlips();
    loadMovers();
    initGoldPriceFetch();
});