import type { Product, DiscountRule, ProductBundle } from '@/types';

export class PricingService {
  static calculateGrossProfit(product: Product): number {
    return product.price - product.cost;
  }

  static calculateGrossMargin(product: Product): number {
    if (product.price === 0) return 0;
    return ((product.price - product.cost) / product.price) * 100;
  }

  static calculateProfitMargin(product: Product, targetMargin: number): number {
    return product.cost / (1 - targetMargin / 100);
  }

  static applyDiscount(price: number, rule: DiscountRule): number {
    switch (rule.type) {
      case 'percentage':
        return Math.round(price * rule.value * 100) / 100;
      case 'fixed':
        return Math.max(0, Math.round((price - rule.value) * 100) / 100);
      case 'bundle':
        return price;
      default:
        return price;
    }
  }

  static calculateBundlePrice(price: number, rule: DiscountRule, quantity: number): number {
    if (rule.type !== 'bundle' || !rule.bundleCount) return price * quantity;
    const bundleSets = Math.floor(quantity / (rule.bundleCount + rule.value));
    const remainder = quantity % (rule.bundleCount + rule.value);
    return (bundleSets * rule.bundleCount + remainder) * price;
  }

  static getBundleTotalPrice(bundle: ProductBundle, products: Product[]): number {
    let total = 0;
    bundle.productIds.forEach((pid) => {
      const product = products.find((p) => p.id === pid);
      if (product) {
        total += product.price;
      }
    });
    return Math.round(total * 100) / 100;
  }

  static getBundleTotalCost(bundle: ProductBundle, products: Product[]): number {
    let total = 0;
    bundle.productIds.forEach((pid) => {
      const product = products.find((p) => p.id === pid);
      if (product) {
        total += product.cost;
      }
    });
    return Math.round(total * 100) / 100;
  }

  static getBundleDiscountAmount(bundle: ProductBundle, products: Product[]): number {
    const totalPrice = this.getBundleTotalPrice(bundle, products);
    return Math.round((totalPrice - bundle.bundlePrice) * 100) / 100;
  }

  static getBundleSavingsPercentage(bundle: ProductBundle, products: Product[]): number {
    const totalPrice = this.getBundleTotalPrice(bundle, products);
    if (totalPrice === 0) return 0;
    return Math.round(((totalPrice - bundle.bundlePrice) / totalPrice) * 10000) / 100;
  }

  static calculateDiscountedPriceForProducts(
    productIds: string[],
    products: Product[],
    discountRules: DiscountRule[]
  ): number {
    let total = 0;
    productIds.forEach((pid) => {
      const product = products.find((p) => p.id === pid);
      if (product) {
        let price = product.price;
        discountRules.forEach((rule) => {
          if (rule.type !== 'bundle') {
            price = this.applyDiscount(price, rule);
          }
        });
        total += price;
      }
    });
    return Math.round(total * 100) / 100;
  }

  static getBestPriceForBundle(
    bundle: ProductBundle,
    products: Product[],
    discountRules: DiscountRule[]
  ): { price: number; viaBundle: boolean } {
    const bundlePrice = bundle.bundlePrice;
    const discountedPrice = this.calculateDiscountedPriceForProducts(
      bundle.productIds,
      products,
      discountRules
    );
    if (bundlePrice <= discountedPrice) {
      return { price: bundlePrice, viaBundle: true };
    }
    return { price: discountedPrice, viaBundle: false };
  }

  static calculateTotalRevenue(
    products: Product[],
    soldQuantities: Record<string, number>,
    discounts: DiscountRule[] = [],
    bundles: ProductBundle[] = [],
    soldBundles: Record<string, number> = {}
  ): { revenue: number; cost: number; profit: number } {
    let revenue = 0;
    let cost = 0;

    Object.entries(soldQuantities).forEach(([productId, qty]) => {
      const product = products.find((p) => p.id === productId);
      if (!product) return;

      cost += product.cost * qty;

      let itemRevenue = product.price * qty;
      discounts.forEach((rule) => {
        if (rule.type === 'bundle') {
          itemRevenue = PricingService.calculateBundlePrice(product.price, rule, qty);
        } else {
          itemRevenue = PricingService.applyDiscount(itemRevenue, rule);
        }
      });

      revenue += itemRevenue;
    });

    Object.entries(soldBundles).forEach(([bundleId, qty]) => {
      const bundle = bundles.find((b) => b.id === bundleId);
      if (!bundle) return;

      const bundleCost = this.getBundleTotalCost(bundle, products);
      cost += bundleCost * qty;

      const bestDeal = this.getBestPriceForBundle(bundle, products, discounts);
      revenue += bestDeal.price * qty;
    });

    return {
      revenue: Math.round(revenue * 100) / 100,
      cost: Math.round(cost * 100) / 100,
      profit: Math.round((revenue - cost) * 100) / 100,
    };
  }
}
