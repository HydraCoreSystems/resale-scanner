import type { SoldRow } from "@rs/core";
import { VendorError, type BarcodeProduct, type BarcodeProvider, type NameMatch, type NamingProvider, type SoldProvider, type SoldQuery } from "./types";

/**
 * Stand ins for a vendor that has no key on the server. They never invent anything. Every call fails with a 503 vendor
 * error, the route refunds the scan, and the phone shows that the data is not available. Used by every hosted build.
 */
export class UnavailableNaming implements NamingProvider {
  readonly id = "unavailable-naming";
  readonly dataSource = "real" as const;
  async matchImage(): Promise<NameMatch[]> {
    throw new VendorError("naming", "not configured", 503);
  }
}

export class UnavailableBarcode implements BarcodeProvider {
  readonly id = "unavailable-barcode";
  readonly dataSource = "real" as const;
  async lookup(): Promise<BarcodeProduct | null> {
    throw new VendorError("barcode", "not configured", 503);
  }
}

export class UnavailableSold implements SoldProvider {
  readonly id = "unavailable-sold";
  readonly dataSource = "real" as const;
  async fetchSold(_q: SoldQuery): Promise<SoldRow[]> {
    throw new VendorError("sold", "not configured", 503);
  }
}
