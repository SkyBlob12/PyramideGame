/**
 * Tokens de design pour l'ambiance « soirée » : fond très sombre, accents néon.
 *
 * Tout le styling passe par ces constantes : aucune valeur de couleur ou
 * d'espacement en dur dans les composants.
 */
import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export const colors = {
  /** Fonds, du plus profond au plus clair. */
  bg: '#08060F',
  bgElevated: '#120E20',
  surface: '#1A1430',
  surfaceAlt: '#241B45',
  border: '#33285C',

  text: '#F5F3FF',
  textMuted: '#A79FCB',
  textFaint: '#6F6796',

  /** Accents néon. `neon` est la couleur d'action principale. */
  neon: '#A855F7',
  neonSoft: '#7E22CE',
  cyan: '#22D3EE',
  hot: '#F472B6',
  gold: '#FBBF24',

  danger: '#FB7185',
  success: '#4ADE80',

  /** Cartes à jouer. */
  cardFace: '#FBFAFF',
  cardBack: '#2A1D57',
  cardBackLine: '#7C3AED',
  suitRed: '#E11D48',
  suitBlack: '#141024',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

export const typography = {
  display: { fontSize: 40, fontWeight: '800', letterSpacing: -0.5 },
  title: { fontSize: 26, fontWeight: '700' },
  heading: { fontSize: 19, fontWeight: '700' },
  body: { fontSize: 15, fontWeight: '500' },
  label: { fontSize: 13, fontWeight: '600', letterSpacing: 0.4 },
  caption: { fontSize: 11, fontWeight: '600', letterSpacing: 1.2 },
  mono: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 8,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
} satisfies Record<string, TextStyle>;

/**
 * Les seules propriétés que `glow()` renseigne.
 *
 * Typer le retour en `ViewStyle` entier serait plus simple mais faux : étaler
 * un `ViewStyle` dans le style d'un `TextInput` y injecte des propriétés de vue
 * (`userSelect` et consorts) que `TextStyle` refuse. Ce `Pick` garde le helper
 * utilisable aussi bien sur une vue que sur du texte.
 */
export type Glow = Pick<
  ViewStyle,
  'shadowColor' | 'shadowOpacity' | 'shadowRadius' | 'shadowOffset' | 'elevation'
>;

/**
 * Halo néon. Sur Android, `shadowColor` est ignoré au profit d'`elevation`
 * (gris) : on double donc le halo par une bordure teintée dans les composants.
 */
export function glow(color: string, intensity = 1): Glow {
  return {
    shadowColor: color,
    shadowOpacity: 0.55 * intensity,
    shadowRadius: 16 * intensity,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8 * intensity,
  };
}

/** Durées d'animation, en ms. */
export const motion = {
  flip: 420,
  deal: 320,
  fade: 180,
  pop: 260,
} as const;
