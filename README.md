# MADAR

سامانهٔ مدیریت مدرسهٔ MADAR، شامل نصب مستقل هر مدرسه و پنل مرکزی مالک.

دموی آنلاین: https://madar-farhang-demo.netlify.app

فناوری‌ها: React، TypeScript، Vite، Tailwind CSS، Node.js، Express، Prisma و MySQL.

## ساختار مخزن

```text
MADAR/
├── core/       # نصب مستقل هر مدرسه
│   ├── backend/
│   ├── frontend/
│   ├── database/
│   └── docs/
└── central/    # پنل مرکزی مالک
    ├── backend/
    ├── frontend/
    └── docs/
```

## MADAR Core

نسخهٔ مستقل هر مدرسه؛ شامل وب‌سایت مدرسه و پنل‌های مدیر، معلم، دانش‌آموز و والد. هر نصب Core دیتابیس و تنظیمات مستقل خودش را دارد.

## MADAR Central

پنل مالک برای مدیریت نصب‌های مدارس، اشتراک‌ها و قابلیت‌ها. Central برنامه‌ای مستقل با دیتابیس و احراز هویت جداگانه است. برای شروع، [راهنمای MADAR Central](central/README.md) را ببینید.

## اجرای محلی با Docker و ساخت خودکار مدرسه

با Docker می‌توانید Central را بالا بیاورید و از داخل پنل مرکزی، برای هر مدرسه یک سایت
مستقل (دیتابیس، فایل‌ها و مدیر جدا) به‌صورت خودکار بسازید:

```powershell
node scripts/setup-local.mjs
docker compose --profile build-only build
docker compose up -d
docker compose exec central npm run owner:create
```

بعد <http://localhost:5100> را باز کنید. راهنمای کامل و هشدارهای امنیتی:
[docs/PROVISIONING.md](docs/PROVISIONING.md)

## نکتهٔ امنیتی

فایل‌های `.env` و Secretهای واقعی نباید در Git ثبت شوند. برای هر بخش فقط از `.env.example` همان بخش به‌عنوان نمونه استفاده کنید.
