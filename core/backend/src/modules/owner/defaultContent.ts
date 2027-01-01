import { prisma } from "../../config/prisma";

/**
 * Structural defaults every fresh installation needs so the admin can work from day one:
 * news/event/gallery categories, grade levels, a few default gallery photos (the bundled
 * public school photos), generic facilities and hero/about pictures.
 * Idempotent: existing rows are never duplicated or overwritten; gallery/facilities are
 * only seeded while empty, so admin deletions/edits are respected on re-runs.
 * No sample news, teachers, students or invented statistics.
 */
export const NEWS_CATEGORIES = [
  { name: "اطلاعیه", slug: "announcements" }, { name: "آموزشی", slug: "educational" },
  { name: "فرهنگی", slug: "cultural" }, { name: "ورزشی", slug: "sports" },
  { name: "مسابقات", slug: "competitions" }, { name: "اردو", slug: "camps" },
];
export const EVENT_CATEGORIES = [
  { name: "جشن", slug: "celebrations" }, { name: "آموزشی", slug: "educational" },
  { name: "ورزشی", slug: "sports" }, { name: "فرهنگی", slug: "cultural" },
  { name: "اردو", slug: "camps" }, { name: "جلسه", slug: "meetings" },
];
export const GALLERY_CATEGORIES = [
  { name: "اردوها", slug: "camps" }, { name: "مسابقات", slug: "competitions" },
  { name: "جشن‌ها", slug: "celebrations" }, { name: "کلاس‌ها", slug: "classes" },
  { name: "مراسم‌ها", slug: "ceremonies" }, { name: "فعالیت‌های فرهنگی", slug: "cultural" },
];
const GRADE_NAMES = ["اول", "دوم", "سوم", "چهارم", "پنجم", "ششم", "هفتم", "هشتم", "نهم", "دهم", "یازدهم", "دوازدهم"];
/** Bundled public photos (copied into the uploads volume by the container entrypoint). */
export const DEFAULT_PHOTOS = {
  hero: "/uploads/school.jpg", about: "/uploads/classroom.jpg",
  gallery: [
    { title: "نمای مدرسه", imageUrl: "/uploads/school.jpg", cat: "ceremonies" },
    { title: "کلاس درس", imageUrl: "/uploads/classroom.jpg", cat: "classes" },
    { title: "کتابخانهٔ مدرسه", imageUrl: "/uploads/library.jpg", cat: "cultural" },
    { title: "حیاط مدرسه", imageUrl: "/uploads/schoolYard.jpg", cat: "celebrations" },
    { title: "سالن ورزشی", imageUrl: "/uploads/salonVarzeshi.jpg", cat: "competitions" },
    { title: "سالن اجتماعات", imageUrl: "/uploads/salonEjtemat.jpg", cat: "ceremonies" },
    { title: "اردوی دانش‌آموزی", imageUrl: "/uploads/ordoo.jpg", cat: "camps" },
    { title: "مسابقات شطرنج", imageUrl: "/uploads/chess.jpg", cat: "competitions" },
  ],
};

type CatDelegate = {
  findFirst: (a: { where: { OR: [{ slug: string }, { name: string }] } }) => Promise<{ id: number } | null>;
  create: (a: { data: { name: string; slug: string } }) => Promise<{ id: number }>;
};
async function ensureCategories(delegate: CatDelegate, list: { name: string; slug: string }[]) {
  const ids: Record<string, number> = {};
  for (const c of list) {
    const found = await delegate.findFirst({ where: { OR: [{ slug: c.slug }, { name: c.name }] } });
    ids[c.slug] = found ? found.id : (await delegate.create({ data: c })).id;
  }
  return ids;
}

export async function ensureDefaultContent(): Promise<void> {
  await ensureCategories(prisma.newsCategory as unknown as CatDelegate, NEWS_CATEGORIES);
  await ensureCategories(prisma.eventCategory as unknown as CatDelegate, EVENT_CATEGORIES);
  const galleryCats = await ensureCategories(prisma.galleryCategory as unknown as CatDelegate, GALLERY_CATEGORIES);

  for (let i = 0; i < GRADE_NAMES.length; i++) {
    const level = i + 1;
    const found = await prisma.gradeLevel.findFirst({ where: { OR: [{ level }, { name: `پایهٔ ${GRADE_NAMES[i]}` }] } });
    if (!found) await prisma.gradeLevel.create({ data: { level, name: `پایهٔ ${GRADE_NAMES[i]}`, sortOrder: level } });
  }

  if ((await prisma.galleryImage.count()) === 0) {
    await prisma.galleryImage.createMany({
      data: DEFAULT_PHOTOS.gallery.map((g, i) => ({ title: g.title, imageUrl: g.imageUrl, categoryId: galleryCats[g.cat], sortOrder: i + 1 })),
    });
  }
  if ((await prisma.facility.count()) === 0) {
    await prisma.facility.createMany({
      data: [
        { title: "کلاس‌های درس", description: "کلاس‌هایی روشن و منظم برای یادگیری بهتر دانش‌آموزان.", icon: "monitor", imageUrl: "/uploads/classroom.jpg", sortOrder: 1 },
        { title: "کتابخانه", description: "کتابخانه‌ای آرام با کتاب‌های داستان، علمی و آموزشی مناسب هر پایه.", icon: "library", imageUrl: "/uploads/library.jpg", sortOrder: 2 },
        { title: "سالن ورزشی", description: "فضای ورزشی برای فعالیت‌های بدنی و مسابقات دانش‌آموزی.", icon: "dumbbell", imageUrl: "/uploads/salonVarzeshi.jpg", sortOrder: 3 },
        { title: "حیاط و فضای باز", description: "حیاطی امن و پرنشاط برای زنگ‌های تفریح و فعالیت‌های گروهی.", icon: "trees", imageUrl: "/uploads/schoolYard.jpg", sortOrder: 4 },
      ],
    });
  }
  const info = await prisma.schoolInfo.findFirst({ orderBy: { id: "asc" } });
  if (info && (!info.heroImageUrl || !info.aboutImageUrl)) {
    await prisma.schoolInfo.update({
      where: { id: info.id },
      data: { heroImageUrl: info.heroImageUrl ?? DEFAULT_PHOTOS.hero, aboutImageUrl: info.aboutImageUrl ?? DEFAULT_PHOTOS.about },
    });
  }
}
