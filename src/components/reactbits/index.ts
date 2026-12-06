import type React from 'react';
import GlassSurfaceImpl from './GlassSurface.jsx';
import AnimatedListImpl from './AnimatedList.jsx';
import CardNavImpl from './CardNav.jsx';
import HoldButtonImpl from './HoldButton.jsx';
import MagnetImpl from './Magnet.jsx';
import AnimatedContentImpl from './AnimatedContent.jsx';
import type {
  AnimatedContentProps,
  AnimatedListItem,
  AnimatedListProps,
  CardNavProps,
  GlassSurfaceProps,
  HoldButtonProps,
  MagnetProps,
} from './types';

export type {
  AnimatedContentProps,
  AnimatedListItem,
  AnimatedListObjectItem,
  AnimatedListProps,
  CardNavCta,
  CardNavItem,
  CardNavLink,
  CardNavProps,
  GlassSurfaceProps,
  HoldButtonProps,
  MagnetProps,
} from './types';

export const GlassSurface = GlassSurfaceImpl as unknown as React.FC<GlassSurfaceProps>;
export const AnimatedList = AnimatedListImpl as unknown as <
  T extends AnimatedListItem = AnimatedListItem,
>(
  props: AnimatedListProps<T>
) => React.ReactElement | null;
export const CardNav = CardNavImpl as unknown as React.FC<CardNavProps>;
export const HoldButton = HoldButtonImpl as unknown as React.FC<HoldButtonProps>;
export const Magnet = MagnetImpl as unknown as React.FC<MagnetProps>;
export const AnimatedContent = AnimatedContentImpl as unknown as React.FC<AnimatedContentProps>;
