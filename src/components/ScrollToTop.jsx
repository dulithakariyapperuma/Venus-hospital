import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * Restores scroll position on navigation.
 *
 * Plain route changes go to the top. A URL carrying a #hash scrolls to that
 * element instead - without this the unconditional scrollTo(0, 0) would
 * silently defeat every anchor link on the site.
 */
export default function ScrollToTop() {
    const { pathname, hash } = useLocation();

    useEffect(() => {
        if (!hash) {
            window.scrollTo(0, 0);
            return;
        }

        const id = decodeURIComponent(hash.slice(1));

        // The target may not be mounted yet on a fresh page load (service
        // cards, for instance, render once the API responds), so retry briefly
        // before giving up and going to the top.
        let frame;
        const deadline = Date.now() + 2000;

        const tryScroll = () => {
            const el = document.getElementById(id);
            if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "start" });
                return;
            }
            if (Date.now() < deadline) {
                frame = requestAnimationFrame(tryScroll);
            } else {
                window.scrollTo(0, 0);
            }
        };

        frame = requestAnimationFrame(tryScroll);
        return () => cancelAnimationFrame(frame);
    }, [pathname, hash]);

    return null;
}
