import { useEffect } from "react";
import { useBrand } from "./useBrand";

/** Sets the browser tab title, e.g. "اخبار | <school display name>" (the name comes from the backend, see useBrand). */
export function usePageTitle(title?: string) {
  const { brand, ready } = useBrand();
  const name = brand.school.displayName;
  useEffect(() => {
    if (!ready) return; // keep the page's own title until the school name is known
    document.title = title ? `${title} | ${name}` : name;
  }, [title, name, ready]);
}
