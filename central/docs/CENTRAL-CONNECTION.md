# اتصال Central به نصب‌های مدرسه (Task 5)

این سند قرارداد API، متغیرهای محیطی و روش اجرای محلی را از سمت **MADAR Central** توضیح می‌دهد. سمت مدرسه: `docs/CENTRAL-CONNECTION.md` در MADAR School Core.

## اصول
- **نصب به Central وصل می‌شود، نه برعکس.** Central هرگز به سرور مدرسه یا دیتابیس آن درخواست نمی‌فرستد؛ پورت ورودی در سرور مدرسه لازم نیست.
- **هر درخواست امضا دارد** (Ed25519). کلید خصوصی نصب فقط در `.env` همان سرور است؛ Central فقط **کلید عمومی** هر نصب را نگه می‌دارد، پس نشت دیتابیس Central اجازهٔ جعل درخواست نمی‌دهد.
- **هر پاسخ Central هم امضا دارد** و به همان درخواست (nonce) گره خورده است؛ نصب پاسخ جعلی یا تکراری را نمی‌پذیرد.
- **هیچ داده‌ای از دانش‌آموز، والد، معلم، نمره یا محتوای مدرسه** نمی‌آید یا نمی‌رود. گزارش نصب یک فهرست مجاز ثابت دارد (شناسه، نسخه، نسخهٔ ساختار دیتابیس، تعداد تنظیمات امکانات).
- Central مرجع هویت، رنگ و لوگو، امکانات مجاز و اشتراک است؛ نصب آن‌ها را اعمال می‌کند.

## راه‌اندازی در Central
1. `npm run db:deploy` (Migration تازهٔ فقط‌افزایشی: `20261227090000_central_link`) و `npx prisma generate`.
2. `npm run connect:keys` ← خط `CENTRAL_SIGNING_PRIVATE_KEY=...` را در `backend/.env` بگذارید و Central را دوباره راه بیندازید. همین دستور **کلید عمومی** و اثر انگشت آن را نشان می‌دهد (برای مالک مدرسه).
3. در پنل: مدرسه را بسازید ← تب «کد فعال‌سازی»: کد بسازید (فقط یک‌بار نمایش داده می‌شود) ← کلید عمومی و کد را به مالک سرور مدرسه بدهید.
4. در تب «اتصال نصب»: وضعیت، اطلاعات فنی، غیرفعال/فعال‌سازی و بازنشانی.

## وضعیت‌ها
| وضعیت | معنی |
|---|---|
| `PENDING_ACTIVATION` | هنوز نصبی با کد فعال نشده (ردیف نصب وجود ندارد) |
| `CONNECTED` | آخرین گزارش کمتر از آستانهٔ قطع پیش رسیده |
| `DISCONNECTED` | بیش از `CONNECT_DISCONNECT_AFTER_SEC` گزارشی نیامده (حداقل ۳ فاصلهٔ گزارش و هیچ‌گاه کمتر از ۱۵ دقیقه). با اولین گزارش دوباره `CONNECTED` می‌شود |
| `DISABLED` | مالک غیرفعال کرده؛ گزارش‌ها `403 INSTALLATION_DISABLED` می‌گیرند و تنظیمات ارسال نمی‌شود |

قطع ارتباط هر دقیقه توسط یک Sweeper ثبت می‌شود و در هر حال در پنل «مشتق‌شده» از زمان آخرین گزارش هم دیده می‌شود. رویدادها (فعال‌سازی، قطع، اتصال دوباره، غیرفعال، فعال، بازنشانی) در «فعالیت‌ها» ثبت می‌شوند؛ هیچ کلید، کد یا امضایی در آن‌ها نیست.

## پروتکل امضا (نسخهٔ ۱)
سرصفحه‌ها: `X-Madar-Installation` (UUID نصب)، `X-Madar-Timestamp` (میلی‌ثانیه)، `X-Madar-Nonce` (۳۲ کاراکتر hex تصادفی)، `X-Madar-Signature` (base64)، `X-Madar-Protocol: 1`.

متن امضاشدهٔ درخواست (جداشده با `\n`):
`MADAR-REQ-1`, `METHOD`, `PATH`, `installationId`, `timestamp`, `nonce`, `sha256-hex(bodyBytes)`

متن امضاشدهٔ پاسخ: `MADAR-RES-1`, `status`, `nonce-درخواست`, `timestamp-پاسخ`, `sha256-hex(bodyBytes)` (سرصفحه‌های `X-Madar-Timestamp` و `X-Madar-Signature` در پاسخ).

کلیدها: خصوصی = PKCS8 DER در base64؛ عمومی = SPKI DER در base64. فایل مشترک `protocol.ts` در هر دو پروژه **یکسان بایت‌به‌بایت** است و یک «بردار آزمایشی» ثابت در هر دو تست بررسی می‌شود.

قواعد Central: زمان درخواست حداکثر ±۵ دقیقه با ساعت سرور اختلاف داشته باشد (`STALE_REQUEST`)؛ هر `nonce` فقط یک بار (جدول `connection_nonces`، یکتا روی شناسه + nonce؛ نسخهٔ تکراری `REPLAY`)؛ امضا با کلید عمومی ثبت‌شده؛ نصب ناشناخته و امضای اشتباه هر دو `401 UNAUTHORIZED` (وجود یا نبود نصب فاش نمی‌شود). nonce فقط بعد از امضای درست ذخیره می‌شود (ارسال‌کنندهٔ جعلی نمی‌تواند جدول را پر کند).

## نقاط پایانی (`/api/v1/connect`)
| متد | مسیر | توضیح |
|---|---|---|
| GET | `/public-key` | کلید عمومی Central + اثر انگشت (عمومی، بدون امضا). مالک مدرسه باید آن را پین کند |
| POST | `/activate` | فعال‌سازی اولیه با کد یک‌بارمصرف (محدودیت ۲۰ درخواست/۱۵ دقیقه برای هر IP) |
| POST | `/heartbeat` | گزارش حیات + دریافت تنظیمات در صورت تغییر |

**Activate** — بدنه: `{ protocol:1, activationCode, installationId, publicKey, coreVersion, schemaVersion }`. امضا با **کلید خصوصی متناظر با `publicKey` همان بدنه** (اثبات مالکیت کلید). موفق: `200 { success, data:{ activated:true, installationId, status:"CONNECTED", heartbeatIntervalSec, centralKeyFingerprint } }` (امضاشده). خطاها: `400 CODE_INVALID | INVALID_BODY | MALFORMED | INSTALLATION_MISMATCH`، `401 BAD_SIGNATURE | STALE_REQUEST | REPLAY`، `409 CODE_USED | CODE_REVOKED | CODE_EXPIRED | SCHOOL_INACTIVE | ALREADY_ACTIVATED | INSTALLATION_ID_IN_USE`، `503 CONNECT_NOT_CONFIGURED`. مصرف کد اتمیک است (یک تراکنش با قفل ردیف مدرسه و `updateMany` شرطی)؛ از چند فعال‌سازی هم‌زمان فقط یکی موفق می‌شود. کد فقط به‌صورت HMAC ذخیره شده است؛ متن اصلی هیچ‌جا نیست.

**Heartbeat** — بدنه: `{ protocol:1, report:{ installationId, product:{name,version}, schemaVersion, featureOverrides }, configVersion, forceConfig? }` (هر فیلد اضافه رد می‌شود: `INVALID_BODY`). موفق: `200 { success, data:{ serverTime, status:"CONNECTED", heartbeatIntervalSec, configVersion, config } }` که `config` فقط وقتی هست که `configVersion` گزارش‌شده با نسخهٔ فعلی فرق دارد یا `forceConfig` باشد، و گرنه `null`. نصب غیرفعال: `403 INSTALLATION_DISABLED` (امضاشده، بدون تنظیمات).

**قالب `config`** (فقط همین پنج بخش): `school {name, shortName, schoolType, logoUrl}`، `theme {primaryColor, accentColor}`، `features {disabled:[{moduleKey, role}]}`، `subscription {status, planName, startsAt, endsAt} | null`، `license {schoolStatus}`. `configVersion` = ۱۶ نویسهٔ اول SHA-256 همین JSON؛ تنظیمات بدون Hook در سرویس‌ها و در هر Heartbeat محاسبه می‌شود، پس هیچ تغییری گم نمی‌شود.

## متغیرهای محیطی (Central)
| نام | توضیح |
|---|---|
| `CENTRAL_SIGNING_PRIVATE_KEY` | **محرمانه.** کلید Ed25519 (PKCS8 base64). اختیاری؛ نبودنش = اتصال‌ها `503`. با `npm run connect:keys` ساخته می‌شود. نامعتبر = خطا هنگام شروع |
| `CONNECT_HEARTBEAT_INTERVAL_SEC` | فاصلهٔ گزارش (۳۰ تا ۳۶۰۰، پیش‌فرض ۳۰۰) |
| `CONNECT_DISCONNECT_AFTER_SEC` | آستانهٔ قطع (پیش‌فرض بزرگ‌تر از ۳ برابر فاصله و ۹۰۰) |
هیچ مقدار محرمانه پیش‌فرض ندارد. نمونهٔ کامل: `backend/.env.example`.

## چرخش (rotation) کلید Central
با تغییر `CENTRAL_SIGNING_PRIVATE_KEY` همهٔ نصب‌ها پاسخ Central را رد می‌کنند تا کلید عمومی تازه را در `.env` خود بگذارند. اگر کلید نصبی گم شد: «بازنشانی اتصال» در پنل + کد جدید + فعال‌سازی دوباره.

## تنظیمات مدرسه در Central
فیلدهای تازهٔ مدرسه: `logoUrl` (فقط https)، `primaryColor`، `accentColor` (`#RRGGBB`؛ همان قواعد خوانایی نصب: متن سفید روی رنگ اصلی و متن تیره روی رنگ تأکیدی کنتراست ≥ ۴٫۵). خالی = پیش‌فرض محصول.

## تست‌ها
- `npm run test:connect` — بدون دیتابیس، ۴۹ بررسی: فعال‌سازی موفق، اعتبارنامهٔ نامعتبر، کد تکراری/لغو/منقضی، درخواست جعلی، Replay، نصب غیرفعال، قطع ارتباط و بازگشت، همگام‌سازی تنظیمات، نبود Secret.
- `npm run test:it` — شامل `src/tests/connect.it.ts` روی HTTP واقعی و MySQL آزمایشی (شامل مسابقهٔ ۴ فعال‌سازی هم‌زمان).
