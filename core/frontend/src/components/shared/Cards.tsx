import { Link } from "react-router-dom";
import { formatDate, formatTime } from "../../lib/format";
import { EventItem, NewsItem } from "../../types";
import Reveal from "../motion/Reveal";
import Tilt from "../motion/Tilt";

/** The picture zooms slowly when the card is hovered. */
function Cover({ src, alt }: { src: string | null; alt: string }) {
  return (
    <div className="overflow-hidden">
      {src ? (
        <img src={src} alt={alt} loading="lazy" className="aspect-[16/10] w-full object-cover transition duration-700 group-hover:scale-110" />
      ) : (
        <div className="aspect-[16/10] w-full bg-gradient-to-br from-primary/15 to-accent/20" aria-hidden="true" />
      )}
    </div>
  );
}

/** `index` only decides the order of the entrance (cards of one row come in one after another). */
export function NewsCard({ item, index = 0 }: { item: NewsItem; index?: number }) {
  return (
    <Reveal delay={(index % 3) * 110} className="h-full">
      <Tilt as="article" className="group h-full overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-primary/10">
        <Cover src={item.imageUrl} alt={item.title} />
        <div className="p-5">
          <p className="text-xs text-primary">
            {item.category.name} - {formatDate(item.publishedAt)}
          </p>
          <h3 className="mt-2 text-lg font-bold leading-8">
            <Link to={`/news/${item.slug}`} className="hover:text-primary">{item.title}</Link>
          </h3>
          <p className="mt-2 line-clamp-3 text-sm leading-7 text-ink/70">{item.summary}</p>
        </div>
      </Tilt>
    </Reveal>
  );
}

export function EventCard({ item, index = 0 }: { item: EventItem; index?: number }) {
  return (
    <Reveal delay={(index % 3) * 110} className="h-full">
      <Tilt as="article" className="group h-full overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-primary/10">
        <Cover src={item.imageUrl} alt={item.title} />
        <div className="p-5">
          <p className="tilt-pop inline-block rounded-lg bg-accent px-3 py-1 text-sm font-bold text-ink shadow-sm">
            {formatDate(item.eventDate)}
          </p>
          <h3 className="mt-3 text-lg font-bold leading-8">{item.title}</h3>
          <p className="mt-1 text-sm text-ink/70">
            ساعت {formatTime(item.startTime)} - {item.location}
          </p>
        </div>
      </Tilt>
    </Reveal>
  );
}
