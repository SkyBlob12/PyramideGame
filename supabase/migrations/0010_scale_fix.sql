-- =============================================================================
-- La Pyramide : correction du barème « double »
-- =============================================================================
-- Le barème `double` vaut deux fois le NUMÉRO de l'étage, pas un doublement
-- cumulatif d'un étage au suivant.
--
--   étage    1   2   3   4   5
--   row      1   2   3   4   5
--   double   2   4   6   8  10      (et non 1, 2, 4, 8, 16)
--
-- Seule `sips_for_row` change. Les annonces déjà enregistrées gardent le
-- montant figé dans `claims.sips` au moment de leur création, ce qui est
-- voulu : une manche déjà jouée ne se recalcule pas.
-- =============================================================================

create or replace function sips_for_row(p_row int, p_scale text default 'row')
returns int language sql immutable as $$
  select case
    when p_scale = 'double' then p_row * 2
    else p_row
  end;
$$;
