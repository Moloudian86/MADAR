import { ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";

/**
 * The one dialog of the whole site (admin, teacher, student, parent all use it).
 * - Rendered in <body> through a portal, so no parent (Header, Sidebar, page wrapper, animation) can move or clip it:
 *   it is positioned against the browser window and always sits in the middle.
 * - The page behind it cannot scroll; the dialog body scrolls on its own, the title bar stays visible.
 * - Closes with Escape or a click on the dark background.
 */

// Several dialogs can be open together (e.g. a confirm inside a form): the page unlocks only when the last one closes.
let openCount = 0;
let saved: { overflow: string; paddingInlineEnd: string } | null = null;

function lockPage() {
  if (openCount++ === 0) {
    const body = document.body;
    saved = { overflow: body.style.overflow, paddingInlineEnd: body.style.paddingInlineEnd };
    const bar = window.innerWidth - document.documentElement.clientWidth; // keep the page from jumping sideways when the scrollbar disappears
    body.style.overflow = "hidden";
    if (bar > 0) body.style.paddingInlineEnd = `${bar}px`;
  }
}
function unlockPage() {
  if (--openCount === 0 && saved) {
    document.body.style.overflow = saved.overflow;
    document.body.style.paddingInlineEnd = saved.paddingInlineEnd;
    saved = null;
  }
}

export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    lockPage();
    return unlockPage;
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={title}
        className="modal-dialog flex w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-primary/10 px-6 py-4">
          <h2 className="text-xl font-extrabold text-primary">{title}</h2>
          <button onClick={onClose} aria-label="بستن" className="rounded-lg p-1 text-2xl leading-none text-ink/50 hover:bg-primary/10">×</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
