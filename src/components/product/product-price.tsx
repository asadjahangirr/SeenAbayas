import { Copy } from "@/components/cms/content-provider";
import type { CollectionPiece } from "@/data/collection";
import { formatGbp } from "@/lib/money";

export function ProductPrice({ pricePence, sale }: Pick<NonNullable<CollectionPiece["commerce"]>, "pricePence" | "sale">) {
  return (
    <span className="product-price">
      {sale && (
        <span className="product-price__regular">
          <span className="sr-only"><Copy text={"Regular price"} /> </span>
          <s>{formatGbp(sale.regularPricePence)}</s>
        </span>
      )}
      <span>
        {sale && <span className="sr-only"><Copy text={"Sale price"} /> </span>}
        {formatGbp(pricePence)}
      </span>
      {sale && <span className="product-price__discount">{sale.discountPercent}<Copy text={"% off"} /></span>}
    </span>
  );
}
