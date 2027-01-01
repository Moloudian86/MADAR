// Shapes of the data the API sends (see docs/API.md).
export interface PageMeta { page: number; limit: number; total: number; totalPages: number }
export interface SchoolInfo {
  name: string; slogan: string; shortIntro: string; about: string; philosophy: string; address: string;
  phone: string; email: string; workingHours: string; latitude: number | null; longitude: number | null; heroImageUrl: string | null; aboutImageUrl: string | null;
  shortName: string | null; schoolType: string | null; logoUrl: string | null; principalName?: string | null; storyText?: string | null;
}
/** GET /brand (public): the product name and the identity of THIS school (names + logo). All displayed names come from here. */
/** Colours of the website (GET /brand -> theme). `palette` is a map of named tokens: a fuller palette later only adds keys. */
export interface Theme { version: 1; mode: "light"; palette: { primary: string; accent: string }; customized: boolean }
export interface Brand {
  product: { name: string };
  /** absent when talking to a server older than stage 2 -> the product default colours */
  theme?: Theme;
  school: { name: string; shortName: string; schoolType: string | null; slogan?: string; displayName: string; logoUrl: string | null; configured: boolean };
}
export interface Statistic { id: number; label: string; value: number; suffix: string | null }
/** GET /homepage (public): the hero picture (null = the default look) and the ACTIVE statistics, in display order. */
export interface HomepageStat { id: number; label: string; value: number; prefix: string | null; suffix: string | null; sortOrder: number }
export interface HomepageData { heroImageUrl: string | null; stats: HomepageStat[] }
export interface Category { id: number; name: string; slug: string }
export interface NewsItem {
  id: number; title: string; slug: string; summary: string; imageUrl: string | null;
  author: string; publishedAt: string; category: Category;
}
export interface NewsDetail extends NewsItem { content: string }
export interface EventItem {
  id: number; title: string; description: string; imageUrl: string | null;
  eventDate: string; startTime: string; location: string; category: Category;
}
export interface Facility { id: number; title: string; description: string; icon: string | null; imageUrl: string | null }
export interface Teacher {
  id: number; firstName: string; lastName: string; position: string; subject: string; degree: string;
  experienceYears: number; bio: string | null; imageUrl: string | null;
}
export interface GalleryImage {
  id: number; title: string; description: string | null; imageUrl: string; takenAt: string | null; category: Category;
}
