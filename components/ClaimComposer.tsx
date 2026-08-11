import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { NeonButton } from '@/components/NeonButton';
import { PlayingCard } from '@/components/PlayingCard';
import { TargetPicker } from '@/components/TargetPicker';
import { rankLabel } from '@/lib/cards';
import type { Card } from '@/lib/cards';
import type { HandCardView, PlayerView } from '@/lib/types';
import { colors, radius, spacing, typography } from '@/theme';

interface ClaimComposerProps {
  visible: boolean;
  /** La carte de pyramide en jeu. */
  pyramidCard: Card;
  sips: number;
  hand: HandCardView[];
  players: PlayerView[];
  myPlayerId: string;
  onCancel: () => void;
  onConfirm: (targetId: string, handCardId: string) => void;
  busy?: boolean;
}

/**
 * Composition d'une annonce, en plein écran.
 *
 * Le choix de la carte se fait ici et non dans la main affichée en bas de
 * l'écran de jeu : sur un téléphone posé sur une table, sélectionner une carte
 * au vu de tous trahirait l'intention avant même l'annonce.
 *
 * Les cartes sont montrées face cachée, y compris au mode assisté : le joueur
 * mise sur un emplacement, pas sur une valeur qu'on lui rappellerait. Le
 * serveur ne vérifie pas la correspondance, c'est ce qui permet de bluffer.
 */
export function ClaimComposer({
  visible,
  pyramidCard,
  sips,
  hand,
  players,
  myPlayerId,
  onCancel,
  onConfirm,
  busy,
}: ClaimComposerProps) {
  const [cardId, setCardId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);

  // Repartir de zéro à chaque ouverture : garder la sélection précédente
  // ferait annoncer la mauvaise carte au coup suivant.
  useEffect(() => {
    if (visible) {
      setCardId(null);
      setTargetId(null);
    }
  }, [visible]);

  const ready = cardId !== null && targetId !== null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.eyebrow}>
            {sips} gorgée{sips > 1 ? 's' : ''} en jeu
          </Text>
          <Text style={styles.title}>
            Annoncer un {rankLabel(pyramidCard.rank)}
          </Text>

          <Text style={styles.step}>1. Quelle carte tu mises</Text>
          <View style={styles.hand}>
            {hand.map((card) => {
              const selected = card.id === cardId;
              return (
                <Pressable
                  key={card.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Miser la carte ${card.slot}`}
                  accessibilityState={{ selected }}
                  onPress={() => setCardId(card.id)}
                  style={selected && styles.cardSelected}
                >
                  <PlayingCard card={undefined} faceUp={false} size="md" highlight={selected} />
                  <Text style={[styles.slot, selected && styles.slotSelected]}>{card.slot}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.step}>2. Qui boit</Text>
          <TargetPicker
            players={players}
            myPlayerId={myPlayerId}
            selectedId={targetId}
            onSelect={setTargetId}
          />

          <View style={styles.actions}>
            <NeonButton
              label="Annoncer"
              onPress={() => ready && onConfirm(targetId, cardId)}
              disabled={!ready}
              loading={busy}
              block
            />
            <NeonButton label="Annuler" variant="ghost" onPress={onCancel} block />
          </View>

          <Text style={styles.warning}>
            Si on t'accuse, cette carte est révélée. Bluff démasqué : tu bois le double.
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 6, 15, 0.94)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.md,
  },
  eyebrow: {
    ...typography.caption,
    color: colors.gold,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  title: { ...typography.title, color: colors.text, textAlign: 'center' },
  step: { ...typography.label, color: colors.textMuted, marginTop: spacing.sm },
  hand: { flexDirection: 'row', justifyContent: 'center', gap: spacing.md },
  cardSelected: { transform: [{ translateY: -8 }] },
  slot: { ...typography.caption, color: colors.textFaint, textAlign: 'center' },
  slotSelected: { color: colors.gold },
  actions: { gap: spacing.sm, marginTop: spacing.md },
  warning: {
    ...typography.caption,
    color: colors.textFaint,
    textAlign: 'center',
  },
});

export default ClaimComposer;
