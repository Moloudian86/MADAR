import { Dumbbell, FlaskConical, Laptop, Library, LucideIcon, Monitor, MoonStar, Presentation, School, Trees } from "lucide-react";
import { Facility, Teacher } from "../../types";
import FlipCard from "../motion/FlipCard";
import Reveal from "../motion/Reveal";

// The database stores icon NAMES; we map them to real icons here. Unknown name -> a school icon.
const ICONS: Record<string, LucideIcon> = {
  monitor: Monitor, "flask-conical": FlaskConical, library: Library, dumbbell: Dumbbell,
  "moon-star": MoonStar, laptop: Laptop, presentation: Presentation, trees: Trees,
};

/** Front: picture (or icon) and name. Back (on hover / focus / tap): the description. */
export function FacilityCard({ item, index = 0 }: { item: Facility; index?: number }) {
  const Icon = (item.icon && ICONS[item.icon]) || School;
  return (
    <Reveal delay={(index % 4) * 100} kind="scale">
      <FlipCard
        label={`${item.title}: ${item.description}`}
        className="h-80"
        front={
          <>
            {item.imageUrl ? (
              <img src={item.imageUrl} alt="" loading="lazy" className="h-48 w-full object-cover" />
            ) : (
              <div className="flex h-48 w-full items-center justify-center bg-gradient-to-br from-primary/10 to-accent/20 text-primary" aria-hidden="true">
                <Icon className="h-16 w-16" strokeWidth={1.4} />
              </div>
            )}
            <div className="p-5">
              <h3 className="flex items-center gap-2 text-lg font-bold"><Icon className="h-5 w-5 shrink-0 text-accent-dark" aria-hidden="true" />{item.title}</h3>
              <p className="mt-2 text-xs text-ink/50">برای دیدن توضیحات، نشانگر را روی کارت ببرید یا آن را لمس کنید</p>
            </div>
          </>
        }
        back={
          <div className="flex h-full flex-col justify-center bg-gradient-to-br from-primary to-primary-deep p-6">
            <Icon className="h-9 w-9 text-accent" aria-hidden="true" />
            <h3 className="mt-3 text-lg font-extrabold">{item.title}</h3>
            <p className="mt-2 line-clamp-6 text-sm leading-7 text-white/85">{item.description}</p>
          </div>
        }
      />
    </Reveal>
  );
}

/** Front: photo, name and position. Back: subject, degree and the short biography. */
export function TeacherCard({ item, index = 0 }: { item: Teacher; index?: number }) {
  const initials = `${item.firstName[0] ?? ""}‌${item.lastName[0] ?? ""}`;
  const name = `${item.firstName} ${item.lastName}`;
  return (
    <Reveal delay={(index % 4) * 100} kind="scale">
      <FlipCard
        label={`${name}، ${item.position}`}
        className="h-80"
        front={
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            {item.imageUrl ? (
              <img src={item.imageUrl} alt="" loading="lazy" className="h-28 w-28 rounded-full object-cover ring-4 ring-accent/60" />
            ) : (
              <div className="flex h-28 w-28 items-center justify-center rounded-full bg-primary text-3xl font-extrabold text-white ring-4 ring-accent/60" aria-hidden="true">{initials}</div>
            )}
            <h3 className="mt-4 text-lg font-bold">{name}</h3>
            <p className="text-sm font-medium text-primary">{item.position}</p>
            <p className="mt-3 text-xs text-ink/50">اطلاعات بیشتر</p>
          </div>
        }
        back={
          <div className="flex h-full flex-col justify-center bg-gradient-to-br from-primary to-primary-deep p-6 text-center">
            <h3 className="text-lg font-extrabold">{name}</h3>
            <p className="mt-1 text-sm text-accent">{item.subject} - {item.degree}</p>
            {item.bio && <p className="mt-3 line-clamp-6 text-sm leading-7 text-white/85">{item.bio}</p>}
          </div>
        }
      />
    </Reveal>
  );
}
