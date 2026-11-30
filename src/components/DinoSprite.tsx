import React from 'react';
import { motion } from 'motion/react';
import { VARIANT_PALETTE } from '../lib/companionCatalog';
import type { CompanionConfig, CompanionMood } from '../lib/platformTypes';

interface DinoSpriteProps {
  config: CompanionConfig;
  mood?: CompanionMood;
  size?: number;
  showBackground?: boolean;
  className?: string;
}

/**
 * Crisp 24x24 pixel-art dinosaur sprite matching the alawiEMU handheld mascot proportions.
 * Renders dynamic expressions, hats/accessories, palettes, and pixel backgrounds using
 * compositor-only animations that automatically respect prefers-reduced-motion.
 */
export const DinoSprite: React.FC<DinoSpriteProps> = ({
  config,
  mood = 'idle',
  size = 88,
  showBackground = false,
  className = '',
}) => {
  const pal = VARIANT_PALETTE[config.variant] ?? VARIANT_PALETTE.sage;
  const isSleeping = mood === 'sleeping' || config.pose === 'cozy';
  const isCelebrating = mood === 'celebrating' || config.pose === 'victory';
  const isExcited = mood === 'excited' || mood === 'welcome';
  const isFocused = mood === 'playing' || config.pose === 'gamer';
  const isStarry = config.pose === 'starry' || mood === 'celebrating';

  const bounceAnim = isCelebrating
    ? { y: [0, -4, 0, -3, 0] }
    : isExcited
    ? { y: [0, -3, 0] }
    : isSleeping
    ? { y: [0, 0.5, 0] }
    : { y: [0, -1, 0] };

  const bounceTransition = isCelebrating
    ? { duration: 0.7, repeat: Infinity, repeatDelay: 0.9 }
    : isExcited
    ? { duration: 0.55, repeat: Infinity, repeatDelay: 1.4 }
    : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' as const };

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center select-none overflow-hidden rounded-lg ${className}`}
    >
      {/* Optional Pixel-Art Background Environment */}
      {showBackground && (
        <svg
          viewBox="0 0 24 24"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full"
        >
          {config.background === 'bench' && (
            <>
              <rect x="0" y="0" width="24" height="24" fill="#141619" />
              <rect x="0" y="19" width="24" height="1" fill="#24272E" />
              <rect x="0" y="20" width="24" height="4" fill="#191B1F" />
            </>
          )}
          {config.background === 'crt-den' && (
            <>
              <rect x="0" y="0" width="24" height="24" fill="#101318" />
              {[2, 5, 8, 11, 14, 17, 20].map((y) => (
                <rect key={y} x="0" y={y} width="24" height="1" fill="#1A2029" />
              ))}
              <rect x="1" y="1" width="22" height="1" fill="#2B3646" />
            </>
          )}
          {config.background === 'starfield' && (
            <>
              <rect x="0" y="0" width="24" height="24" fill="#0F1219" />
              <rect x="3" y="3" width="1" height="1" fill="#E5E7EB" />
              <rect x="19" y="4" width="1" height="1" fill="#F5C76B" />
              <rect x="7" y="7" width="1" height="1" fill="#7C9A7A" />
              <rect x="21" y="10" width="1" height="1" fill="#E5E7EB" />
              <rect x="2" y="12" width="1" height="1" fill="#9CA3AF" />
              <rect x="16" y="2" width="1" height="1" fill="#D4441F" />
            </>
          )}
          {config.background === 'shelf' && (
            <>
              <rect x="0" y="0" width="24" height="24" fill="#16171A" />
              <rect x="1" y="6" width="22" height="1" fill="#2E323B" />
              <rect x="2" y="3" width="2" height="3" fill="#D4441F" />
              <rect x="5" y="3" width="2" height="3" fill="#558B47" />
              <rect x="8" y="3" width="2" height="3" fill="#4B79A1" />
              <rect x="18" y="3" width="3" height="3" fill="#3B3F4A" />
              <rect x="0" y="20" width="24" height="4" fill="#1D2026" />
            </>
          )}
          {config.background === 'arcade' && (
            <>
              <rect x="0" y="0" width="24" height="24" fill="#171412" />
              <rect x="0" y="0" width="24" height="2" fill="#D4441F" />
              <rect x="0" y="2" width="24" height="1" fill="#E2B64F" />
              <rect x="2" y="19" width="20" height="5" fill="#24201C" />
            </>
          )}
        </svg>
      )}

      {/* Animated Pixel Dinosaur */}
      <motion.svg
        viewBox="0 0 24 24"
        shapeRendering="crispEdges"
        animate={bounceAnim}
        transition={bounceTransition}
        role="img"
        aria-label={`alawiEMU pixel dinosaur companion (${mood})`}
        className="relative z-10 w-full h-full"
      >
        {/* Outline / Silhouette */}
        <rect x="9" y="4" width="7" height="1" fill="#0B0C0E" />
        <rect x="8" y="5" width="9" height="1" fill="#0B0C0E" />
        <rect x="7" y="6" width="11" height="5" fill="#0B0C0E" />
        <rect x="6" y="11" width="10" height="7" fill="#0B0C0E" />
        <rect x="3" y="16" width="4" height="3" fill="#0B0C0E" />
        <rect x="4" y="15" width="3" height="2" fill="#0B0C0E" />
        <rect x="7" y="18" width="9" height="3" fill="#0B0C0E" />
        <rect x="8" y="21" width="3" height="1" fill="#0B0C0E" />
        <rect x="13" y="21" width="3" height="1" fill="#0B0C0E" />

        {/* Head & Snout Fill */}
        <rect x="9" y="5" width="7" height="1" fill={pal.bodyLight} />
        <rect x="8" y="6" width="9" height="4" fill={pal.body} />
        <rect x="10" y="6" width="5" height="1" fill={pal.bodyLight} />
        <rect x="8" y="10" width="8" height="1" fill={pal.bodyDark} />

        {/* Body & Tail Fill */}
        <rect x="7" y="11" width="6" height="7" fill={pal.body} />
        <rect x="7" y="12" width="1" height="5" fill={pal.bodyDark} />
        <rect x="4" y="16" width="3" height="2" fill={pal.body} />
        <rect x="5" y="17" width="2" height="1" fill={pal.bodyDark} />

        {/* Ribbed Belly */}
        <rect x="12" y="11" width="3" height="7" fill={pal.belly} />
        <rect x="12" y="13" width="3" height="1" fill={pal.bellyDark} />
        <rect x="12" y="15" width="3" height="1" fill={pal.bellyDark} />
        <rect x="12" y="17" width="3" height="1" fill={pal.bellyDark} />

        {/* Feet */}
        <rect x="8" y="19" width="3" height="2" fill={pal.body} />
        <rect x="13" y="19" width="3" height="2" fill={pal.body} />
        <rect x="8" y="20" width="3" height="1" fill={pal.bodyDark} />
        <rect x="13" y="20" width="3" height="1" fill={pal.bodyDark} />

        {/* Eyes & Expression */}
        {isSleeping ? (
          <>
            <rect x="10" y="7" width="2" height="1" fill="#0B0C0E" />
            <rect x="14" y="9" width="2" height="1" fill="#0B0C0E" />
          </>
        ) : isStarry ? (
          <>
            <rect x="10" y="6" width="2" height="2" fill="#0B0C0E" />
            <rect x="10" y="6" width="1" height="1" fill="#F5C76B" />
            <rect x="11" y="7" width="1" height="1" fill="#FFFFFF" />
            <rect x="12" y="9" width="4" height="1" fill="#0B0C0E" />
          </>
        ) : isFocused ? (
          <>
            <rect x="10" y="7" width="2" height="1" fill="#0B0C0E" />
            <rect x="10" y="6" width="2" height="1" fill={pal.bodyDark} />
            <rect x="11" y="7" width="1" height="1" fill="#FFFFFF" />
            <rect x="13" y="9" width="3" height="1" fill="#0B0C0E" />
          </>
        ) : (
          <>
            <rect x="10" y="6" width="2" height="2" fill="#0B0C0E" />
            <rect x="10" y="6" width="1" height="1" fill="#FFFFFF" />
            <rect x="12" y="8" width="1" height="1" fill="#0B0C0E" />
            <rect x="13" y="9" width="3" height="1" fill="#0B0C0E" />
            <rect x="16" y="8" width="1" height="1" fill="#0B0C0E" />
          </>
        )}

        {/* Held Item Slot (handheld, link-cable, golden-cart, pokeball-charm, hex-wand, coffee-mug) */}
        {(!config.heldItem || config.heldItem === 'handheld') && (
          <>
            <rect x="15" y="11" width="5" height="7" fill="#0B0C0E" />
            <rect x="16" y="10" width="3" height="2" fill={pal.cart} />
            <rect x="16" y="12" width="3" height="5" fill="#4B505A" />
            <rect x="16" y="12" width="3" height="2" fill="#8FA38A" />
            <rect x="16" y="15" width="1" height="1" fill="#181A1F" />
            <rect x="18" y="15" width="1" height="1" fill="#D4441F" />
          </>
        )}
        {config.heldItem === 'link-cable' && (
          <>
            <rect x="15" y="12" width="4" height="5" fill="#0B0C0E" />
            <rect x="16" y="13" width="2" height="3" fill="#4B505A" />
            <rect x="19" y="13" width="2" height="1" fill="#7C9A7A" />
            <rect x="20" y="14" width="1" height="2" fill="#7C9A7A" />
            <rect x="19" y="16" width="3" height="1" fill="#D4441F" />
          </>
        )}
        {config.heldItem === 'golden-cart' && (
          <>
            <rect x="15" y="11" width="6" height="7" fill="#0B0C0E" />
            <rect x="16" y="12" width="4" height="5" fill="#E2B64F" />
            <rect x="17" y="13" width="2" height="2" fill="#FFF3C4" />
            <rect x="16" y="16" width="4" height="1" fill="#8E681B" />
          </>
        )}
        {config.heldItem === 'pokeball-charm' && (
          <>
            <rect x="16" y="12" width="4" height="5" fill="#0B0C0E" />
            <rect x="17" y="12" width="2" height="2" fill="#D4441F" />
            <rect x="16" y="14" width="4" height="1" fill="#0B0C0E" />
            <rect x="17" y="14" width="2" height="1" fill="#FFFFFF" />
            <rect x="17" y="15" width="2" height="2" fill="#F4F4F5" />
          </>
        )}
        {config.heldItem === 'hex-wand' && (
          <>
            <rect x="15" y="15" width="2" height="2" fill="#3B3F4A" />
            <rect x="17" y="13" width="2" height="2" fill="#5B9BD5" />
            <rect x="19" y="11" width="2" height="2" fill="#93C5FD" />
            <rect x="20" y="10" width="1" height="1" fill="#FFFFFF" />
          </>
        )}
        {config.heldItem === 'coffee-mug' && (
          <>
            <rect x="15" y="13" width="5" height="5" fill="#0B0C0E" />
            <rect x="16" y="14" width="3" height="3" fill="#F4F4F5" />
            <rect x="19" y="14" width="2" height="3" fill="#D4441F" />
            <rect x="17" y="11" width="1" height="2" fill="#D1D5DB" />
            <rect x="19" y="12" width="1" height="1" fill="#9CA3AF" />
          </>
        )}

        {/* Little Dino Arm Holding Item */}
        <rect x="11" y="14" width="4" height="2" fill={pal.bodyLight} />
        <rect x="11" y="15" width="4" height="1" fill={pal.bodyDark} />

        {/* Unlockable Hats & Accessories */}
        {config.hat === 'retro-cap' && (
          <>
            <rect x="8" y="3" width="8" height="2" fill="#D4441F" />
            <rect x="6" y="4" width="3" height="1" fill="#9E2D10" />
            <rect x="10" y="3" width="4" height="1" fill="#F06B47" />
          </>
        )}

        {config.hat === 'crown' && (
          <>
            <rect x="9" y="2" width="1" height="2" fill="#E2B64F" />
            <rect x="12" y="1" width="1" height="3" fill="#F5C76B" />
            <rect x="15" y="2" width="1" height="2" fill="#E2B64F" />
            <rect x="9" y="3" width="7" height="2" fill="#D99B38" />
            <rect x="12" y="3" width="1" height="1" fill="#D4441F" />
          </>
        )}

        {config.hat === 'visor' && (
          <>
            <rect x="9" y="6" width="8" height="2" fill="#2A313D" />
            <rect x="10" y="6" width="6" height="1" fill="#5B9BD5" />
          </>
        )}

        {config.hat === 'headphones' && (
          <>
            <rect x="8" y="3" width="9" height="1" fill="#2E323B" />
            <rect x="7" y="4" width="1" height="4" fill="#2E323B" />
            <rect x="17" y="4" width="1" height="4" fill="#2E323B" />
            <rect x="7" y="6" width="2" height="3" fill="#D4441F" />
            <rect x="16" y="6" width="2" height="3" fill="#D4441F" />
          </>
        )}

        {config.hat === 'star-antenna' && (
          <>
            <rect x="12" y="2" width="1" height="3" fill="#8A92A0" />
            <rect x="11" y="1" width="3" height="1" fill="#5B9BD5" />
            <rect x="12" y="0" width="1" height="2" fill="#93C5FD" />
          </>
        )}

        {config.hat === 'explorer-scarf' && (
          <>
            <rect x="8" y="10" width="7" height="2" fill="#D4441F" />
            <rect x="7" y="11" width="2" height="3" fill="#B03314" />
            <rect x="10" y="10" width="2" height="1" fill="#F5C76B" />
          </>
        )}

        {config.hat === 'cartridge-charm' && (
          <>
            <rect x="16" y="9" width="3" height="3" fill="#E2B64F" />
            <rect x="17" y="10" width="1" height="1" fill="#FFFFFF" />
          </>
        )}

        {/* Mood FX: Sleeping Zzz, Sweating Drop, or Celebrating Confetti Pixels */}
        {isSleeping && (
          <>
            <rect x="18" y="4" width="2" height="1" fill="#9CA3AF" />
            <rect x="19" y="5" width="1" height="1" fill="#9CA3AF" />
            <rect x="18" y="6" width="2" height="1" fill="#9CA3AF" />
            <rect x="21" y="2" width="2" height="1" fill="#D1D5DB" />
          </>
        )}

        {mood === 'sweating' && (
          <>
            <rect x="18" y="5" width="1" height="1" fill="#93C5FD" />
            <rect x="17" y="6" width="3" height="2" fill="#60A5FA" />
            <rect x="18" y="7" width="1" height="1" fill="#EFF6FF" />
          </>
        )}

        {isCelebrating && (
          <>
            <rect x="3" y="4" width="1" height="1" fill="#D4441F" />
            <rect x="20" y="3" width="1" height="1" fill="#E2B64F" />
            <rect x="5" y="8" width="1" height="1" fill="#7C9A7A" />
            <rect x="21" y="7" width="1" height="1" fill="#5B9BD5" />
          </>
        )}
      </motion.svg>
    </div>
  );
};
