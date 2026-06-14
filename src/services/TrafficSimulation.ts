import type { Product, Scene, SimulationResult, StallItem, DiscountRule, ProductBundle } from '@/types';
import { PricingService } from './PricingService';

interface SimulationContext {
  products: Product[];
  bundles: ProductBundle[];
  stallItems: StallItem[];
  scene: Scene;
  startHour: number;
  totalHours: number;
  discountRules: DiscountRule[];
}

export class TrafficSimulation {
  private static isPeakHour(scene: Scene, hour: number): boolean {
    return scene.peakHours.some(([start, end]) => hour >= start && hour <= end);
  }

  private static calculateHourlyTraffic(scene: Scene, hour: number): number {
    let base = scene.trafficPerHour;
    if (this.isPeakHour(scene, hour)) {
      base *= 1.8;
    } else {
      base *= 0.6;
    }
    const variance = 0.8 + Math.random() * 0.4;
    return Math.floor(base * variance);
  }

  private static calculateTagMatchScore(product: Product, scene: Scene): number {
    const matched = product.tags.filter((tag) =>
      scene.preferredTags.includes(tag)
    ).length;
    return matched / Math.max(product.tags.length, 1);
  }

  private static calculatePriceScore(product: Product, scene: Scene, discountRules: DiscountRule[]): number {
    const avgPrice = scene.avgSpend / 2;
    let effectivePrice = product.price;

    if (discountRules.length > 0) {
      const percentageDiscount = discountRules.find((d) => d.type === 'percentage');
      if (percentageDiscount) {
        effectivePrice = PricingService.applyDiscount(product.price, percentageDiscount);
      }
    }

    const priceRatio = effectivePrice / avgPrice;
    const sensitivity = scene.priceSensitivity;
    if (priceRatio <= 1) {
      return 1 - sensitivity * 0.2 + (discountRules.length > 0 ? 0.1 : 0);
    }
    return Math.max(0, 1 - sensitivity * (priceRatio - 1) * 0.5 + (discountRules.length > 0 ? 0.05 : 0));
  }

  private static calculateBundleTagMatchScore(bundle: ProductBundle, products: Product[], scene: Scene): number {
    let totalScore = 0;
    let count = 0;
    bundle.productIds.forEach((pid) => {
      const product = products.find((p) => p.id === pid);
      if (product) {
        const matched = product.tags.filter((tag) => scene.preferredTags.includes(tag)).length;
        totalScore += matched / Math.max(product.tags.length, 1);
        count++;
      }
    });
    return count > 0 ? totalScore / count : 0;
  }

  private static calculateBundlePriceScore(
    bundle: ProductBundle,
    products: Product[],
    scene: Scene,
    discountRules: DiscountRule[]
  ): number {
    const avgPrice = scene.avgSpend / 2;
    const bestDeal = PricingService.getBestPriceForBundle(bundle, products, discountRules);
    const effectivePrice = bestDeal.price;

    const priceRatio = effectivePrice / avgPrice;
    const sensitivity = scene.priceSensitivity;

    const baseScore = priceRatio <= 1
      ? 1 - sensitivity * 0.2
      : Math.max(0, 1 - sensitivity * (priceRatio - 1) * 0.5);

    const bundleBonus = bestDeal.viaBundle ? 0.15 : 0;

    return Math.min(1, baseScore + bundleBonus);
  }

  private static calculateBundleDisplayBonus(stallItems: StallItem[], bundleId: string): number {
    const bundleOnDisplay = stallItems.some(
      (item) => item.type === 'bundle' && item.bundleId === bundleId
    );
    const hasSignboard = stallItems.some((item) => item.type === 'signboard');
    const hasLighting = stallItems.some((item) => item.type === 'lightstrip');
    const hasPricetag = stallItems.some((item) => item.type === 'pricetag');

    let bonus = 1;
    if (bundleOnDisplay) bonus += 0.35;
    if (hasSignboard) bonus += 0.15;
    if (hasLighting) bonus += 0.1;
    if (hasPricetag) bonus += 0.05;
    return bonus;
  }

  private static isBundleAvailable(bundle: ProductBundle, products: Product[]): boolean {
    if (bundle.stock <= 0) return false;
    if (bundle.productIds.length < 2 || bundle.productIds.length > 4) return false;
    return bundle.productIds.every((pid) => {
      const product = products.find((p) => p.id === pid);
      return product && product.stock > 0;
    });
  }

  private static calculateDisplayBonus(stallItems: StallItem[], productId: string): number {
    const productOnDisplay = stallItems.some(
      (item) => item.type === 'product' && item.productId === productId
    );
    const hasSignboard = stallItems.some((item) => item.type === 'signboard');
    const hasLighting = stallItems.some((item) => item.type === 'lightstrip');
    const hasPricetag = stallItems.some((item) => item.type === 'pricetag');

    let bonus = 1;
    if (productOnDisplay) bonus += 0.3;
    if (hasSignboard) bonus += 0.15;
    if (hasLighting) bonus += 0.1;
    if (hasPricetag) bonus += 0.05;
    return bonus;
  }

  private static selectProductsToBuy(
    visitors: number,
    context: SimulationContext
  ): { soldProducts: Record<string, number>; soldBundles: Record<string, number> } {
    const { products, bundles, scene, stallItems, discountRules } = context;
    const soldProducts: Record<string, number> = {};
    const soldBundles: Record<string, number> = {};

    const availableProducts = products.filter((p) => p.stock > 0);
    const availableBundles = bundles.filter((b) => this.isBundleAvailable(b, products));

    if (availableProducts.length === 0 && availableBundles.length === 0) {
      return { soldProducts, soldBundles };
    }

    type PurchaseOption =
      | { type: 'product'; id: string; score: number }
      | { type: 'bundle'; id: string; score: number };

    const options: PurchaseOption[] = [];

    availableProducts.forEach((product) => {
      const tagScore = this.calculateTagMatchScore(product, scene);
      const priceScore = this.calculatePriceScore(product, scene, discountRules);
      const displayBonus = this.calculateDisplayBonus(stallItems, product.id);
      const score = (tagScore * 0.4 + priceScore * 0.3 + 0.3) * displayBonus;
      options.push({ type: 'product', id: product.id, score });
    });

    availableBundles.forEach((bundle) => {
      const tagScore = this.calculateBundleTagMatchScore(bundle, products, scene);
      const priceScore = this.calculateBundlePriceScore(bundle, products, scene, discountRules);
      const displayBonus = this.calculateBundleDisplayBonus(stallItems, bundle.id);
      const score = (tagScore * 0.4 + priceScore * 0.35 + 0.25) * displayBonus;
      options.push({ type: 'bundle', id: bundle.id, score: score * 1.1 });
    });

    const totalScore = options.reduce((sum, opt) => sum + opt.score, 0);
    if (totalScore === 0) {
      return { soldProducts, soldBundles };
    }

    const hasAnyPromotion = discountRules.length > 0 || bundles.length > 0;
    const buyers = Math.floor(visitors * scene.stayRate * (hasAnyPromotion ? 1.15 : 1));

    const remainingStock: Record<string, number> = {};
    products.forEach((p) => {
      remainingStock[p.id] = p.stock;
    });

    const remainingBundleStock: Record<string, number> = {};
    bundles.forEach((b) => {
      remainingBundleStock[b.id] = b.stock;
    });

    const canBuyBundle = (bundle: ProductBundle): boolean => {
      if ((remainingBundleStock[bundle.id] || 0) <= 0) return false;
      return bundle.productIds.every((pid) => (remainingStock[pid] || 0) > 0);
    };

    const buyBundle = (bundle: ProductBundle) => {
      remainingBundleStock[bundle.id] = (remainingBundleStock[bundle.id] || 0) - 1;
      bundle.productIds.forEach((pid) => {
        remainingStock[pid] = (remainingStock[pid] || 0) - 1;
      });
      soldBundles[bundle.id] = (soldBundles[bundle.id] || 0) + 1;
    };

    const buyProduct = (productId: string) => {
      remainingStock[productId] = (remainingStock[productId] || 0) - 1;
      soldProducts[productId] = (soldProducts[productId] || 0) + 1;
    };

    for (let i = 0; i < buyers; i++) {
      const itemsCount = 1 + Math.floor(Math.random() * 2);
      for (let j = 0; j < itemsCount; j++) {
        const validOptions = options.filter((opt) => {
          if (opt.type === 'product') {
            return (remainingStock[opt.id] || 0) > 0;
          } else {
            const bundle = bundles.find((b) => b.id === opt.id);
            return bundle ? canBuyBundle(bundle) : false;
          }
        });

        if (validOptions.length === 0) break;

        const validTotal = validOptions.reduce((sum, opt) => sum + opt.score, 0);
        let random = Math.random() * validTotal;

        for (const opt of validOptions) {
          random -= opt.score;
          if (random <= 0) {
            if (opt.type === 'product') {
              buyProduct(opt.id);
            } else {
              const bundle = bundles.find((b) => b.id === opt.id);
              if (bundle) {
                buyBundle(bundle);
              }
            }
            break;
          }
        }
      }
    }

    return { soldProducts, soldBundles };
  }

  static simulateHour(context: SimulationContext, currentHour: number): SimulationResult {
    const { products, bundles, scene, startHour, discountRules } = context;
    const absoluteHour = (startHour + currentHour) % 24;

    const visitors = this.calculateHourlyTraffic(scene, absoluteHour);
    const { soldProducts, soldBundles } = this.selectProductsToBuy(visitors, context);

    const { revenue, cost, profit } = PricingService.calculateTotalRevenue(
      products,
      soldProducts,
      discountRules,
      bundles,
      soldBundles
    );

    const totalProductSold = Object.values(soldProducts).reduce((sum, q) => sum + q, 0);
    const totalBundleSold = Object.values(soldBundles).reduce((sum, q) => sum + q, 0);
    const totalItemsSold = totalProductSold + totalBundleSold;

    const buyers = totalItemsSold > 0
      ? Math.floor(visitors * scene.stayRate * (0.7 + Math.random() * 0.3))
      : 0;

    const productSales: Record<string, { sold: number; remaining: number }> = {};
    products.forEach((p) => {
      let sold = soldProducts[p.id] || 0;
      bundles.forEach((b) => {
        if (soldBundles[b.id] && b.productIds.includes(p.id)) {
          sold += soldBundles[b.id];
        }
      });
      productSales[p.id] = {
        sold,
        remaining: Math.max(0, p.stock - sold),
      };
    });

    const bundleSales: Record<string, { sold: number }> = {};
    bundles.forEach((b) => {
      bundleSales[b.id] = {
        sold: soldBundles[b.id] || 0,
      };
    });

    return {
      timestamp: Date.now() + currentHour * 3600000,
      hour: currentHour,
      visitors,
      buyers,
      revenue,
      cost,
      profit,
      productSales,
      bundleSales,
      conversionRate: visitors > 0 ? Math.round((buyers / visitors) * 10000) / 100 : 0,
    };
  }

  static runSimulation(
    products: Product[],
    bundles: ProductBundle[] = [],
    stallItems: StallItem[],
    scene: Scene,
    discountRules: DiscountRule[] = [],
    startHour: number = 18,
    totalHours: number = 4
  ): SimulationResult[] {
    const results: SimulationResult[] = [];
    const context: SimulationContext = {
      products,
      bundles,
      stallItems,
      scene,
      startHour,
      totalHours,
      discountRules,
    };

    let currentProducts = [...products];

    for (let hour = 0; hour < totalHours; hour++) {
      const result = this.simulateHour({ ...context, products: currentProducts }, hour);
      results.push(result);

      currentProducts = currentProducts.map((p) => {
        const sale = result.productSales[p.id];
        return sale ? { ...p, stock: sale.remaining } : p;
      });
    }

    return results;
  }
}
