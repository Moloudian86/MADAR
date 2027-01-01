import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Footer from "./Footer";
import Header from "./Header";

export default function Layout() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3"
      >
        پرش به محتوا
      </a>

      <Header />

      {/* key = the page, so every page change replays a short entrance (fade + slide + light blur; zoom for login / article) */}
      <main id="content">
        <div key={pathname} className={pathname === "/login" || pathname.startsWith("/news/") ? "page-zoom" : "page-in"}>
          <Outlet />
        </div>
      </main>

      <Footer />
    </>
  );
}