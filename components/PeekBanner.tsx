import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { type GameState, nickname } from '@/lib/types';
import { colors, glow, radius, spacing, typography } from '@/theme';

/** Durée d'affichage de la notification, en ms. */
const VISIBLE_FOR = 9000;

/**
 * « X a regardé ses cartes ». Personne ne consulte sa main discrètement : le
 * serveur inscrit l'évènement, tout le monde le voit passer.
 *
 * L'affichage est borné dans le temps côté client, à partir de l'horodatage
 * serveur : la bannière ne doit pas rester collée pendant toute la partie.
 */
export function PeekBanner({ state }: { state: GameState }) {
  const peek = state.lastPeek;
  const [, forceRender] = useState(0);

  const age = peek ? Date.now() - new Date(peek.at).getTime() : Infinity;
  const visible = age >= 0 && age < VISIBLE_FOR;

  // Un seul minuteur, armé sur le temps restant : à son échéance, la bannière
  // disparaît sans qu'un nouveau snapshot soit nécessaire.
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => forceRender((n) => n + 1), VISIBLE_FOR - age + 100);
    return () => clearTimeout(timer);
  }, [visible, age, peek?.at]);

  if (!peek || !visible) return null;

  const isMe = peek.playerId === state.myPlayerId;
  const who = isMe ? 'Tu as' : `${nickname(state, peek.playerId)} a`;

  return (
    <View style={[styles.banner, glow(colors.gold, 0.6)]}>
      <Text style={styles.text}>
        👀 {who} regardé sa main. {isMe ? 'Tu bois' : 'Il ou elle boit'}{' '}
        <Text style={styles.sips}>
          {peek.sips} gorgée{peek.sips > 1 ? 's' : ''}
        </Text>
        .
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  text: { ...typography.body, color: colors.text, textAlign: 'center' },
  sips: { color: colors.gold, fontWeight: '800' },
});

export default PeekBanner;
