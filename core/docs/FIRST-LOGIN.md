# ورود اول با رمز موقت (First login)

- ادمین درخواست ثبت‌نام را تأیید می‌کند → کاربر + دانش‌آموز + کد (مثل 1405-1-001) + رمز موقت ساخته می‌شود و `mustChangePassword = true` ذخیره می‌شود.
- دانش‌آموز با کد دانش‌آموزی + رمز موقت وارد می‌شود → سایت او را به `/change-password` می‌برد.
- تا رمز عوض نشود، همهٔ APIها جز `GET /auth/me` و `POST /auth/change-password` پاسخ 403 با `code: PASSWORD_CHANGE_REQUIRED` می‌دهند.
- `POST /auth/change-password` {currentPassword, newPassword, confirmPassword}: رمز فعلی را بررسی می‌کند، رمز جدید (۸ تا ۶۴ کاراکتر، حرف + عدد) را hash می‌کند، پرچم را false و `passwordChangedAt` را ثبت می‌کند و کوکی تازه می‌دهد؛ توکن‌های قبلی (claim `pwv`) باطل می‌شوند.

## اجرا (بدون پاک کردن دیتابیس)
    cd backend
    npx prisma migrate deploy
    npx prisma generate
    npm run approval:test     # بدون دیتابیس
    npm run dev               # و در پنجرهٔ دوم:  npm run api:test

## والد (Parent)
هنگام تأیید ثبت‌نام، در همان Transaction:
1. شمارهٔ والد (`parentPhone`) به قالب 09xxxxxxxxx تبدیل می‌شود (رقم فارسی، +98، فاصله).
2. اگر Parent با این شماره هست → همان استفاده می‌شود (Parent جدید و رمز جدید ساخته نمی‌شود)؛ فقط به دانش‌آموز جدید وصل می‌شود (ParentStudent).
3. اگر نیست → User(PARENT, phone, hash رمز موقت, mustChangePassword=true) + Parent + ParentStudent ساخته می‌شود. رمز موقت فقط یک‌بار در پاسخ ادمین (`approval.parentCredentials`) است.
4. شمارهٔ والد برای حساب دیگری (مدیر/معلم) → خطای 409 و همه‌چیز Rollback. شمارهٔ غیرموبایل (مثلاً ثابت) → دانش‌آموز تأیید می‌شود ولی حساب والد ساخته نمی‌شود و به ادمین هشدار داده می‌شود.
نیازی به Migration جدید نبود (جدول‌های Parent و ParentStudent از قبل در Schema بودند).
