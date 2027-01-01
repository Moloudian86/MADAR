# MADAR Central

پنل مالک و سامانهٔ مرکزی MADAR برای مدیریت نصب‌های مدارس، اشتراک‌ها، قابلیت‌ها و اتصال نصب‌های مستقل مدرسه.

Central یک برنامهٔ مستقل از MADAR Core است: دیتابیس، احراز هویت، Backend و Frontend جداگانه دارد و نباید با دیتابیس یا Secretهای یک مدرسه اجرا شود.

## ساختار

```text
central/
├── backend/    # Express + TypeScript + Prisma + MySQL
├── frontend/   # React + TypeScript + Vite
└── docs/       # معماری و پروتکل اتصال Central به نصب‌های مدرسه
```

## اجرای محلی

1. در `backend/` فایل `.env.example` را به `.env` کپی و مقادیر واقعی همان محیط را وارد کنید. فایل `.env` نباید commit شود.
2. دیتابیس جداگانهٔ Central را بسازید و Migrationها را اجرا کنید:

```bash
cd backend
npm install
npm run db:generate
npm run db:deploy
npm run owner:create
npm run dev
```

3. Frontend را در ترمینال دیگری اجرا کنید:

```bash
cd frontend
npm install
npm run dev
```

به‌صورت پیش‌فرض Backend روی پورت `5100` و Frontend توسعه روی پورت `5174` اجرا می‌شود.

## مستندات

- [معماری Central](docs/CENTRAL-ARCHITECTURE.md)
- [اتصال Central به نصب مدرسه](docs/CENTRAL-CONNECTION.md)
