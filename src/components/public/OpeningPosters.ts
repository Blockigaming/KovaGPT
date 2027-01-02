import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";

// Editorial photographs. NASA JSC and Unsplash (https://unsplash.com/license).
// xenon-6.2.jpg  NASA Johnson Space Center · ISS043-E-093710
// xenon-6.1.jpg  https://images.unsplash.com/photo-1751378639100-5be5c393672f
// xenon-5.jpg  https://images.unsplash.com/photo-1707828303718-7683d7f44568
// xenon-4.6.jpg  https://images.unsplash.com/photo-1510900767338-8bf61abf2562
// neon-4.6.jpg  https://images.unsplash.com/photo-1755268200934-2e63b19b5ba1
// neon-4.5.jpg  https://images.unsplash.com/photo-1698334846759-2cdc3352dd85
// argon-4.6.jpg  https://images.unsplash.com/photo-1770912395053-cbda6e2f0d21
// argon-4.5.jpg  https://images.unsplash.com/photo-1714976921415-f2d608719ff8
export const posters: Record<ConsumerModelId, string> = {
  "kova-xenon-6.2": "/images/model-openings/xenon-6.2.jpg",
  "kova-xenon-6.1": "/images/model-openings/xenon-6.1.jpg",
  "kova-xenon-5": "/images/model-openings/xenon-5.jpg",
  "kova-xenon-4.6": "/images/model-openings/xenon-4.6.jpg",
  "kova-neon-4.6": "/images/model-openings/neon-4.6.jpg",
  "kova-neon-4.5": "/images/model-openings/neon-4.5.jpg",
  "kova-argon-4.6": "/images/model-openings/argon-4.6.jpg",
  "kova-argon-4.5": "/images/model-openings/argon-4.5.jpg",
};
