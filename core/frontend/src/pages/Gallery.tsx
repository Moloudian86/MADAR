import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import Reveal from "../components/motion/Reveal";
import Lightbox from "../components/shared/Lightbox";
import Chips from "../components/ui/Chips";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useGallery, useGalleryCategories } from "../hooks/useApi";

export default function Gallery() {
  const [sp, setSp] = useSearchParams();
  const category = sp.get("category") ?? "";
  const [open, setOpen] = useState<number | null>(null); // index of the photo shown in the lightbox

  const { data: categories } = useGalleryCategories();
  const { data: images, isLoading, isError, refetch } = useGallery(category);

  return (
    <>
      <PageHeader title="گالری تصاویر" subtitle="لحظه‌هایی از کلاس‌ها، اردوها، مسابقات و جشن‌های مدرسه." />
      <div className="mx-auto max-w-6xl px-4 py-10">
        <Chips
          label="دسته‌بندی گالری"
          active={category}
          onChange={(v) => setSp(v ? { category: v } : {})}
          items={[{ value: "", label: "همه" }, ...(categories ?? []).map((c) => ({ value: c.slug, label: c.name }))]}
        />
        <div className="mt-8">
          {isLoading ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-square" />)}</div>
          ) : isError ? <ErrorState onRetry={() => refetch()} /> : !images?.length ? (
            <EmptyState>تصویری در این دسته وجود ندارد.</EmptyState>
          ) : (
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
              {images.map((img, i) => (
                <li key={img.id}>
                  <Reveal kind="scale" delay={(i % 4) * 80}>
                    <button onClick={() => setOpen(i)} className="group relative block w-full overflow-hidden rounded-2xl shadow-sm ring-1 ring-primary/10 transition duration-300 hover:-translate-y-1 hover:shadow-xl" aria-label={`نمایش بزرگ‌تر: ${img.title}`}>
                      <img src={img.imageUrl} alt={img.title} loading="lazy" className="aspect-square w-full object-cover transition duration-700 group-hover:scale-110" />
                      <span className="pointer-events-none absolute inset-x-0 bottom-0 translate-y-full bg-gradient-to-t from-black/75 to-transparent px-3 pb-3 pt-10 text-start text-sm font-bold text-white transition duration-300 group-hover:translate-y-0 group-focus-visible:translate-y-0">{img.title}</span>
                    </button>
                  </Reveal>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {images && open !== null && images[open] && (
        <Lightbox images={images} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
