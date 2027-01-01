# کادر مدرسه و دسترسی‌ها (مرحلهٔ ۵)

- نقش جدید `STAFF` + ستون‌های `users.position` و `users.permissions` (JSON) — migration: `20261025090000_staff_role_permissions` (فقط افزودن، بدون حذف داده).
- ADMIN به همه‌چیز دسترسی دارد. STAFF فقط به فهرست خودش. بررسی در بک‌اند با `requirePermission(...)` روی هر route انجام می‌شود (نه فقط در فرانت‌اند).
- دسترسی‌ها: MANAGE_ENROLLMENTS، MANAGE_STUDENTS، MANAGE_PARENTS، MANAGE_STAFF، VIEW_MESSAGES، MANAGE_MESSAGES (شامل VIEW_MESSAGES).
- فقط ADMIN دسترسی می‌دهد. کاربر نمی‌تواند role/permissions/isActive خودش را عوض کند (`PATCH /auth/profile` با `.strict()`).
- غیرفعال‌کردن حساب فوراً اثر می‌کند، چون `isActive` در هر درخواست از دیتابیس خوانده می‌شود.
- رمز موقت فقط در پاسخ ساخت حساب است؛ در دیتابیس فقط hash.

## Endpointها (همه زیر /api/v1)
- GET/POST `/panel/admin/staff` — فهرست / افزودن (MANAGE_STAFF)
- PATCH `/panel/admin/staff/:id` و `/:id/status` — ویرایش / فعال‌سازی
- PATCH `/panel/admin/staff/:id/permissions` — فقط ADMIN
- POST `/panel/admin/staff/teachers/:id/account` — حساب برای معلمِ بدون حساب
- GET `/panel/admin/students`، `/parents`، `/stats`، `/classes`
- PATCH `/auth/profile` — «اطلاعات حساب من»
