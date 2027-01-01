/** Soft gold / blue shapes that drift slowly behind a dark section. Purely decorative (hidden from screen readers). */
export default function FloatingShapes({ dense = false }: { dense?: boolean }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <span className="float-a absolute -top-10 start-[8%] h-28 w-28 rounded-full bg-accent/25 blur-[2px]" />
      <span className="float-b absolute top-[38%] end-[6%] h-16 w-16 rotate-12 rounded-2xl border-2 border-accent/50" />
      <span className="float-c absolute bottom-[8%] start-[22%] h-40 w-40 rounded-full border border-white/15" />
      <span className="float-a absolute bottom-[18%] end-[30%] h-6 w-6 rounded-full bg-white/30" />
      {dense && (
        <>
          <span className="float-b absolute top-[12%] end-[34%] h-10 w-10 rounded-full bg-primary-soft/40" />
          <span className="float-c absolute top-[58%] start-[4%] h-20 w-20 rotate-45 rounded-3xl border border-accent/40" />
          <span className="float-a absolute bottom-[34%] end-[12%] h-3 w-3 rounded-full bg-accent" />
        </>
      )}
    </div>
  );
}
