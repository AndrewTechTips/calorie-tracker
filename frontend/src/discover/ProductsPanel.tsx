// Discover → Products (was loadProducts() in
// js/discover.js and its markup in index.html), mounted into
// #discover-panel-products. A live Open Food Facts search: a result opens the
// scan sheet's review form (scan.ts's openProductResult), the same one a
// barcode scan uses, since both are label data rather than an estimate.
//
// The language goes with every search because it chooses which of a
// product's localized fields Open Food Facts searches, so a language switch
// re-runs the current search.
import { useEffect, useRef, useState } from "react";
import { api } from "../api/api";
import { openProductResult } from "../log/scan";
import { toast } from "../components/toast";
import { useLanguage } from "../i18n";
import { DEFAULT_RECIPE_ICON } from "./art";
import { DiscoverCard } from "./DiscoverCard";
import type { Product } from "./discoverStore";
import { useDT } from "./i18n";
import { productMeta } from "./labels";

/** Open Food Facts answers slowly; wait for a pause in typing. */
export const PRODUCT_SEARCH_DEBOUNCE_MS = 400;

type Status = "idle" | "loading" | "done";

export function ProductsPanel() {
  const dt = useDT();
  const lang = useLanguage();
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("romania");
  const [status, setStatus] = useState<Status>("idle");
  const [results, setResults] = useState<Product[]>([]);
  const controller = useRef<AbortController | null>(null);
  // The debounce applies to typing only; the country and the language
  // re-run the search at once.
  const typedAt = useRef(0);

  useEffect(() => {
    const q = query.trim();
    controller.current?.abort();
    if (!q) {
      setResults([]);
      setStatus("idle");
      return;
    }
    const abort = new AbortController();
    const run = () => {
      controller.current = abort;
      setStatus("loading");
      (api.searchProducts({ q, language: lang, ...(country ? { country } : {}) }, { signal: abort.signal }) as Promise<Product[]>).then(
        (list) => {
          if (abort.signal.aborted) return;
          setResults(list);
          setStatus("done");
        },
        (err: unknown) => {
          // Superseded by a newer search: that one owns the loading state.
          if (abort.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
          setStatus("done");
          toast((err instanceof Error && err.message) || dt("discover.loadFailed"), { variant: "error" });
        },
      );
    };
    const typing = Date.now() - typedAt.current < PRODUCT_SEARCH_DEBOUNCE_MS;
    if (!typing) {
      run();
      return () => abort.abort();
    }
    const timer = setTimeout(run, PRODUCT_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, country, lang, dt]);

  const emptyText = status === "idle" ? dt("discover.productsEmpty") : status === "done" && !results.length ? dt("discover.productsNoResults") : null;
  return (
    <>
      <div className="discover-search-row">
        <input
          type="search"
          id="discover-products-search"
          maxLength={50}
          placeholder={dt("discover.searchProductsPlaceholder")}
          aria-label={dt("discover.searchProductsPlaceholder")}
          value={query}
          onChange={(event) => {
            typedAt.current = Date.now();
            setQuery(event.target.value);
          }}
        />
        <select id="discover-products-country" aria-label={dt("discover.countryLabel")} value={country} onChange={(event) => setCountry(event.target.value)}>
          <option value="romania">{dt("discover.countryRomania")}</option>
          <option value="">{dt("discover.countryAny")}</option>
        </select>
      </div>
      <div className="discover-search-loading" id="discover-products-loading" hidden={status !== "loading"}>
        <span className="spinner spinner-sm" />
        <span>{dt("discover.searching")}</span>
      </div>
      <div className="discover-grid" id="discover-products-grid">
        {status === "idle"
          ? null
          : results.map((product, index) => (
              <DiscoverCard
                // biome-ignore lint/suspicious/noArrayIndexKey: products carry no id; the list is replaced whole
                key={index}
                imageUrl={product.image_url}
                iconKey={DEFAULT_RECIPE_ICON}
                name={product.food_name}
                meta={productMeta(product)}
                onClick={() => openProductResult(product)}
              />
            ))}
      </div>
      <p className="empty-state" id="discover-products-empty" hidden={emptyText === null}>
        <span className="empty-state-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
            <path d="M9.5 9.5l5 5m0-5l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
        <span>{emptyText}</span>
      </p>
    </>
  );
}
