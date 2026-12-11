import type { StoreProduct } from "./purchases-client";

export type ProductsState = { status: "ready"; products: StoreProduct[] } | { status: "empty"; products: [] } | { status: "error"; products: [] };

/** Never throws. A rejected store call is an error state with a retry, and an empty list is its own state. */
export async function loadProductsState(fetcher: () => Promise<StoreProduct[]>): Promise<ProductsState> {
  try {
    const p = await fetcher();
    return p.length > 0 ? { status: "ready", products: p } : { status: "empty", products: [] };
  } catch {
    return { status: "error", products: [] };
  }
}
