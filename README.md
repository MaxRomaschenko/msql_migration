# MySQL to PostgreSQL Migration Tool

Сервис для миграции SQL файлов в PostgreSQL с real-time прогрессом.

## 🚀 Быстрый запуск (Docker)

```bash
# Сборка и запуск всех сервисов
docker-compose up -d --build

# Запуск фронтенда
cd frontend && npm install && npm run dev
```

**Готово!** Открой http://localhost:3000

## 📍 Адреса сервисов

| Сервис     | URL                    |
|------------|------------------------|
| Frontend   | http://localhost:3000  |
| API        | http://localhost:3001  |
| PostgreSQL | localhost:5433         |
| Redis      | localhost:6379         |

## 🛠 Локальная разработка (без Docker)

**Требования:** Node.js 18+, PostgreSQL, Redis

```bash
# 1. Backend
npm install
npm run start:api      # API сервер
npm run start:worker   # Worker (в другом терминале)

# 2. Frontend
cd frontend
npm install
npm run dev
```

## 📝 Переменные окружения

```env
PORT=3001
REDIS_HOST=localhost
REDIS_PORT=6379
POSTGRES_HOST=localhost
POSTGRES_PORT=5433
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres
POSTGRES_DB=migration_db
```

## ✨ Как использовать

1. Открой http://localhost:3000
2. Загрузи SQL файл (drag & drop или выбери файл)
3. Нажми "Начать миграцию"
4. Следи за прогрессом в реальном времени
