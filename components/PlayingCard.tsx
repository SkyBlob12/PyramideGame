import { memo } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  withTiming,
} from 'react-native-reanimated';

import { type Card, isRed, rankLabel, suitSymbol } from '@/lib/cards';
import { colors, glow, motion, radius, spacing } from '@/theme';

export type CardSize = 'sm' | 'md' | 'lg';

const SIZES: Record<CardSize, { width: number; height: number; rank: number; pip: number }> = {
  sm: { width: 44, height: 62, rank: 16, pip: 14 },
  md: { width: 68, height: 96, rank: 24, pip: 22 },
  lg: { width: 116, height: 164, rank: 42, pip: 38 },
};

interface Props {
  /** `undefined` tant que la carte n'est pas révélée à ce joueur. */
  card?: Card;
  faceUp: boolean;
  size?: CardSize;
  /** Halo : pour signaler la carte active de la pyramide. */
  highlight?: boolean;
  style?: ViewStyle;
}

/**
 * Une carte à jouer, avec retournement 3D.
 *
 * Le composant ne décide jamais de ce qui est visible : si `faceUp` est vrai
 * mais que `card` est absent (le serveur ne l'a pas envoyée), le dos reste
 * affiché. C'est la garantie côté UI qu'on ne peut pas révéler par erreur.
 */
function PlayingCardComponent({ card, faceUp, size = 'md', highlight, style }: Props) {
  const dims = SIZES[size];
  const revealed = faceUp && card !== undefined;

  const progress = useDerivedValue(() =>
    withTiming(revealed ? 1 : 0, {
      duration: motion.flip,
      easing: Easing.inOut(Easing.cubic),
    }),
  );

  const backStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 800 },
      { rotateY: `${interpolate(progress.value, [0, 1], [0, 180])}deg` },
    ],
    opacity: progress.value < 0.5 ? 1 : 0,
  }));

  const frontStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 800 },
      { rotateY: `${interpolate(progress.value, [0, 1], [-180, 0])}deg` },
    ],
    opacity: progress.value < 0.5 ? 0 : 1,
  }));

  const face = { width: dims.width, height: dims.height };
  const tint = card && isRed(card.suit) ? colors.suitRed : colors.suitBlack;

  return (
    <View
      style={[
        face,
        highlight && [styles.highlight, glow(colors.gold, 1.2)],
        style,
      ]}
    >
      <Animated.View style={[styles.faceLayer, face, styles.back, backStyle]}>
        <View style={styles.backPattern}>
          <Text style={styles.backGlyph}>◆</Text>
        </View>
      </Animated.View>

      <Animated.View style={[styles.faceLayer, face, styles.front, frontStyle]}>
        {card && (
          <>
            <Text style={[styles.corner, { fontSize: dims.rank, color: tint }]}>
              {rankLabel(card.rank)}
            </Text>
            <Text style={[styles.pip, { fontSize: dims.pip, color: tint }]}>
              {suitSymbol(card.suit)}
            </Text>
          </>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  faceLayer: {
    position: 'absolute',
    borderRadius: radius.md,
    backfaceVisibility: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  back: {
    backgroundColor: colors.cardBack,
    borderWidth: 1,
    borderColor: colors.cardBackLine,
  },
  backPattern: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    margin: spacing.xs,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.cardBackLine,
    alignItems: 'center',
    justifyContent: 'center',
    opacity: 0.7,
  },
  backGlyph: {
    color: colors.cardBackLine,
    fontSize: 18,
  },
  front: {
    backgroundColor: colors.cardFace,
    borderWidth: 1,
    borderColor: colors.border,
  },
  corner: {
    fontWeight: '800',
    lineHeight: undefined,
  },
  pip: {
    marginTop: -2,
  },
  highlight: {
    borderRadius: radius.md,
  },
});

export const PlayingCard = memo(PlayingCardComponent);
export const CARD_SIZES = SIZES;
