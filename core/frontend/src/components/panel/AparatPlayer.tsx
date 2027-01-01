import { useState } from "react";
import { Play } from "lucide-react";
import { aparatEmbedUrl } from "../../lib/aparat";

const SAFE_ID = /^[A-Za-z0-9]{3,30}$/;

/**
 * The Aparat player. The address is REBUILT here from the video id (never taken from any text of the database), so only
 * the official Aparat player address can ever be loaded. The player starts only when the user presses play (saves mobile data).
 * The video is played from Aparat, not from the school server.
 */
export default function AparatPlayer({ hash, title, autoLoad = false }: { hash: string; title: string; autoLoad?: boolean }) {
  const [on, setOn] = useState(autoLoad);
  if (!SAFE_ID.test(hash)) return <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">شناسهٔ ویدئو نامعتبر است.</p>;
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-ink/90" dir="ltr">
      {on ? (
        <iframe
          src={aparatEmbedUrl(hash)} title={title} loading="lazy" allowFullScreen
          allow="fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          className="absolute inset-0 h-full w-full border-0"
        />
      ) : (
        <button type="button" onClick={() => setOn(true)} aria-label={`پخش فیلم: ${title}`} className="absolute inset-0 flex items-center justify-center text-white">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 ring-2 ring-white/70 transition hover:bg-white/30"><Play className="h-8 w-8" aria-hidden="true" /></span>
        </button>
      )}
    </div>
  );
}
