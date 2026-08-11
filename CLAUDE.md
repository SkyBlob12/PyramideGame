# CLAUDE.md : La Pyramide

Instructions permanentes pour Claude sur ce projet. À respecter sur chaque génération de code.

---

## 🎯 Le projet

Jeu de cartes de soirée « La Pyramide » (mémoire, bluff, gorgées), en **multijoueur temps réel** :
chaque joueur sur son téléphone, tous dans le même salon via un code à 6 caractères.

La partie se joue en trois phases :

1. **Distribution** : chaque joueur reçoit 4 cartes en répondant à 4 questions (Rouge/Noir,
   Plus/Moins, Dans/Dehors, le signe exact). Faux : il boit. Juste : il désigne qui boit.
   **Carte par carte, à tour de table** : la carte 1 de tout le monde, puis la carte 2, etc.
   Jamais les 4 cartes d'un joueur d'affilée. Les comparaisons Plus/Moins et Dans/Dehors se
   font toujours avec les cartes du joueur lui-même.
2. **Pyramide** : 15 cartes face cachée, base de 5 en bas, sommet à 1.
3. **Jeu** : les cartes de la pyramide se retournent une par une. Qui a la même valeur (ou bluffe)
   distribue des gorgées. La cible peut accepter, ou dire « Tu mens ! ». Le perdant boit le double.
   Regarder sa main, quand l'option est active, coûte les gorgées de l'étage en cours et toute
   la table en est informée : il n'existe pas de consultation discrète.

**Barème des étages**, réglable par l'hôte dans le salon : `row` (1, 2, 3, 4, 5) ou `double`
(2, 4, 6, 8, 10). `double` vaut **deux fois le numéro de l'étage**, ce n'est pas un doublement
cumulatif d'un étage au suivant. Toute nouvelle règle qui compte des gorgées d'étage passe par
`sips_for_row`, jamais par `pyramid_row` en dur. Attention aux contraintes de plage : `double`
monte à 10, et à 20 après doublement pour bluff démasqué.

**Vocabulaire du dépôt** : `étage` (row) 1 = la base, 5 = le sommet, et l'étage vaut son nombre
de gorgées. `gorgée` = sip. `annonce` = claim. `devinette` = guess.

---

## 🏗️ Stack

| Domaine | Choix | Note |
|---|---|---|
| Framework | Expo SDK 54, React Native 0.81, TypeScript strict | Voir la note ci-dessous avant toute montée de version |
| Navigation | `expo-router` (file-based), typed routes activées | |
| État local | `zustand` dans `stores/` | |
| État synchronisé | Supabase (Postgres + Realtime), auth anonyme | |
| Animations | `react-native-reanimated` v4 (+ `react-native-worklets`) | |
| Styles | `StyleSheet` + tokens de `theme/` | |
| Tests logique | `node --test` natif, fichiers `.test.mts` | |
| Tests SQL | psql dans un conteneur Docker Postgres | |

### La version du SDK est contrainte par Expo Go

Le projet est développé et testé dans **Expo Go**, sans build natif. Le SDK est donc épinglé sur
la version que l'app Expo Go de l'App Store embarque, **pas** sur la dernière publiée sur npm.
Aujourd'hui : **SDK 54**. Monter de version sans vérifier ce que supporte Expo Go rend le projet
intestable sur iPhone.

Après toute manipulation de version, réaligner et contrôler :

```bash
npx expo install --check   # les versions collent-elles au SDK
npx expo-doctor            # 18 vérifications, doit être tout vert
```

`babel-preset-expo` doit rester en `devDependencies` : il n'est pas tiré transitivement, et sans
lui Metro échoue sur `Cannot find module 'babel-preset-expo'`.

### Ce qu'on n'utilise pas, et pourquoi

- **NativeWind** : son plugin Babel et son wrapper Metro entrent en concurrence avec le plugin
  worklets de Reanimated 4, qui doit rester le dernier de la chaîne. Gain purement syntaxique,
  risque de build réel. Utiliser `theme/`.
- **TanStack Query** : l'app n'a qu'une seule ressource, poussée par Realtime et toujours
  abonnée. Le cache, l'invalidation et le refetch sont déjà résolus par `state_version`. Ajouter
  Query dupliquerait la source de vérité.
- **i18n** : pas de socle en place, textes en français en dur, assumé. Le jeu est un jeu de
  soirée français dont les règles elles-mêmes sont françaises. Si l'app doit être traduite un
  jour, ce sera une extraction dédiée, pas une contrainte à porter dans chaque écran d'ici là.

---

## 🔐 Le principe qui gouverne tout : le serveur fait autorité

C'est un jeu de **mémoire et de bluff**. Il est cassé dès qu'un client peut lire une carte qu'il
ne devrait pas voir. Trois règles en découlent, non négociables :

### 1. La table `cards` est inaccessible au client

Aucune policy RLS, **aucun `GRANT SELECT`**. Un client qui tente `supabase.from('cards')` se
prend un refus de privilège, pas un résultat vide. Le paquet mélangé n'existe qu'en base.

### 2. La redaction se fait par absence, jamais par un booléen

Une carte que l'appelant n'a pas le droit de voir sort de `get_game_state()` **sans son champ
`card`**. Jamais `{ rank, suit, hidden: true }` : la valeur transiterait quand même sur le
réseau, et un `console.log` suffirait à tricher.

```ts
// ❌ Interdit
{ id, rank: 12, suit: 'hearts', visible: false }
// ✅ À faire
{ id, slot: 2 }                       // valeur absente
{ id, slot: 2, card: { rank: 12, suit: 'hearts' } }  // visible pour cet appelant
```

Le composant `PlayingCard` applique la même discipline : si `card` est absent, il affiche le dos
même quand `faceUp` vaut `true`.

### 3. Un seul canal Realtime, qui ne transporte aucune donnée de jeu

Toute mutation incrémente `games.state_version` (triggers de niveau statement). Le client
s'abonne au seul enregistrement `games` et, à chaque bump, rappelle `get_game_state()`. Le
payload Realtime est un **signal**, jamais une donnée : la ligne `games` ne contient aucune
carte. Ne pas ajouter d'abonnement `postgres_changes` sur `cards`, `guesses` ou `claims`.

---

## 📁 Structure

```
app/                      Routes expo-router
  _layout.tsx             Stack sombre, SafeArea, GestureHandler
  index.tsx               Accueil : pseudo, créer ou rejoindre
  lobby/[code].tsx        Salon
  game/[code].tsx         Partie : aiguillage de phase
components/
  PlayingCard.tsx         Carte avec retournement 3D
  NeonButton.tsx  ErrorBanner.tsx  PlayerList.tsx
  Pyramid.tsx  PlayerHand.tsx  ClaimModal.tsx
  game/                   Vues de phase (DealingView, PlayingView)
hooks/                    Hooks préfixés use*
lib/                      Modules purs et frontière réseau
  cards.ts                Règles du jeu, deck, devinettes (aucune dépendance)
  types.ts                Contrat de get_game_state()
  supabase.ts             Client et session anonyme
  api.ts                  Enveloppes typées des RPC
  package.json            Marqueur ESM local, voir la section Tests
stores/                   Stores Zustand
scripts/bots.mjs          Joueurs factices pour tester le multijoueur en solo
theme/index.ts            Couleurs, espacements, rayons, halos, durées
supabase/
  migrations/000N_*.sql   Migrations numérotées, appliquées dans l'ordre
  test/                   Bootstrap et tests fonctionnels SQL
```

Un seul alias : **`@/*`** vers la racine. Jamais de chemin relatif remontant (`../../`).

---

## 🗄️ Conventions SQL

- **Migrations numérotées** dans `supabase/migrations/`, jamais modifiées après application sur
  le projet réel : ajouter `000N+1_*.sql`.
- Toute fonction exposée au client est **`security definer`** avec **`set search_path = public`**.
- Les fonctions internes sont fermées par **`revoke execute ... from public`**, pas `from anon,
  authenticated` : Postgres accorde EXECUTE à PUBLIC par défaut et les deux rôles en héritent,
  donc révoquer sur les rôles seuls ne ferme rien.
- Les messages d'exception sont **rédigés pour l'utilisateur final** (« Le salon est complet. ») :
  ils remontent tels quels dans `ErrorBanner`.
- `lib/cards.ts` et `supabase/migrations/0003_deck.sql` sont des **miroirs**. Toute règle modifiée
  dans l'un doit l'être dans l'autre, et testée des deux côtés.
- Le client ne fait **jamais** de `.from(...)` : tout passe par `lib/api.ts`.

---

## 🎨 Design et UI

Ambiance soirée : fond très sombre, accents néon. Tout vient de `theme/` : couleur, espacement,
rayon, halo, durée d'animation. Aucune valeur en dur dans un composant.

Cas tolérés : `rgba(0,0,0,x)` pour un fond de modale, `StyleSheet.hairlineWidth`.

### Animations

- `react-native-reanimated` uniquement, jamais l'API `Animated` de base.
- Le plugin `react-native-worklets/plugin` doit rester **le dernier** de `babel.config.js`.
- Tout élément pressable a un retour visuel (`scale` sur `pressed`) et, pour une action de jeu,
  un retour haptique via `expo-haptics`.

### Accessibilité

`accessibilityRole` et `accessibilityLabel` sur chaque `Pressable`. Un appui long qui révèle une
carte porte un `accessibilityHint`.

---

## ✍️ Qualité TypeScript

- Pas de `any`. `unknown` plus type guard si nécessaire.
- Props typées par une `interface` nommée, retours de hooks explicites.
- Composants fonctionnels, un composant par fichier.
- Extraire un hook si la logique hors JSX dépasse ~80 lignes ; découper si le fichier dépasse
  ~120 lignes. Les deux seuils sont indépendants.
- `memo()` sur les composants rendus en liste.
- Ordre des imports : React et React Native, puis libs tierces, puis `@/`, puis relatifs.

---

## 🧪 Tests

### Logique de jeu (`lib/`)

Fichiers `lib/*.test.mts`, exécutés par le runner natif de Node, sans dépendance :

```bash
npm test          # node --test lib/*.test.mts
npm run typecheck # tsc --noEmit
```

Deux pièges déjà rencontrés, à ne pas réintroduire :

- `lib/package.json` contient `{"type": "module"}`. Le projet Expo racine est en CommonJS
  (`babel.config.js`), mais Node a besoin de ce marqueur pour charger les `.ts`/`.mts` de `lib/`
  en ESM. Metro n'en tient pas compte. Ne pas le supprimer.
- `tsconfig.json` inclut `**/*.mts` explicitement : le motif `**/*.ts` ne couvre pas cette
  extension, et les tests seraient silencieusement exclus du typecheck.

### Logique serveur (`supabase/`)

> **Claude ne démarre jamais Docker sur ce poste.** Ni `docker run`, ni `docker start`, ni le
> lancement de Docker Desktop. Le démarrage est lent et perturbe la machine. La suite SQL
> ci-dessous est écrite pour que **l'utilisateur** la lance quand il le décide.
>
> Conséquence sur la façon de travailler : après avoir écrit ou modifié du SQL, ne pas annoncer
> qu'il est validé. Dire ce qui a été écrit, ce qui reste à vérifier, et **proposer à
> l'utilisateur de tester** en lui donnant la commande. Un test non exécuté se signale comme tel.

Les migrations et les RPC se testent sur un vrai Postgres, pas en relisant le SQL :

```bash
docker run -d --name pyramide-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=pyramide \
  -p 55432:5432 postgres:16-alpine
docker cp "supabase/." pyramide-pg:/sql/
docker exec pyramide-pg sh -c 'psql -q -v ON_ERROR_STOP=1 -U postgres -d pyramide \
  -f /sql/test/00_bootstrap.sql -f /sql/migrations/0001_schema.sql \
  -f /sql/migrations/0002_policies.sql -f /sql/migrations/0003_deck.sql \
  -f /sql/migrations/0004_rpc.sql -f /sql/migrations/0005_engine.sql \
  -f /sql/migrations/0006_state.sql -f /sql/migrations/0007_round_robin.sql \
  -f /sql/migrations/0008_rules.sql -f /sql/migrations/0009_state.sql \
  -f /sql/test/01_flow.sql -f /sql/test/02_engine.sql -f /sql/test/03_rules.sql'
```

`02_engine.sql` joue une partie complète : distribution, construction de la pyramide,
retournements, bluff démasqué, accusation à tort, annonce acceptée, fin de partie. Le mélange
étant aléatoire, **relancer la suite plusieurs fois** avant de conclure : chaque exécution
emprunte des chemins différents. Un scénario qui se saute avec un `raise notice` au lieu
d'échouer ne vaut rien, préférer un montage déterministe.

`00_bootstrap.sql` recrée le minimum de Supabase (rôles, `auth.uid()` pilotée par un GUC de
session, publication realtime). Il n'est jamais appliqué au projet réel. Toute nouvelle RPC
s'accompagne d'assertions dans `01_flow.sql`, en particulier sur la **redaction** et sur les
**refus d'autorisation**.

Depuis Git Bash, passer les chemins du conteneur via `sh -c '...'` : sinon MSYS convertit
`/sql/...` en chemin Windows.

### Tester le multijoueur en solo

Deux onglets d'un même navigateur partagent leur session anonyme, donc le même `auth.uid()` et
le même joueur (`join_game` est idempotent). Pour de vrais joueurs distincts, il faut des
stockages distincts : téléphone, fenêtre normale, fenêtre privée, autre navigateur.

Au-delà de deux joueurs, utiliser les bots plutôt que des fenêtres :

```bash
npm run bots -- K7QM3X 3     # 3 bots rejoignent la partie K7QM3X
npm run bots -- --create 3   # les bots jouent une partie entière tout seuls
```

Les bots jouent réellement : ils répondent aux devinettes, distribuent les gorgées, annoncent,
bluffent, accusent, et en mode `--create` le bot hôte fait avancer la pyramide. Leurs décisions
sont aléatoires, l'objectif étant d'exercer le moteur.

Chaque bot est un client Supabase complet avec sa session anonyme persistée dans `.bots/`
(ignoré par git) : relancer réutilise les mêmes comptes au lieu d'en créer d'autres. Ctrl+C les
fait quitter la partie proprement.

### Avant de livrer

```bash
npm run typecheck
npm test
npx expo export --platform web   # prouve que Metro et Babel tiennent, puis: rm -rf dist
```

---

## 🔒 Secrets

- Les seules variables `EXPO_PUBLIC_*` autorisées sont celles **conçues pour être publiques** :
  URL Supabase et clé **publishable** (`sb_publishable_...`). Elles sont en clair dans le bundle,
  c'est normal : la protection vient de la RLS, pas du secret de la clé.
- L'ancienne clé `anon` (JWT `eyJ...`) joue le même rôle et reste lue par `lib/supabase.ts`, mais
  Supabase l'a annoncée dépréciée fin 2026. Utiliser la publishable pour toute nouvelle config.
- Toute clé donnant un accès privilégié (`sb_secret_...`, `service_role`, API tierce payante)
  reste côté serveur, dans une Edge Function qui la lit via `Deno.env.get(...)`.
- `.env` est ignoré par git. `.env.example` documente les variables attendues.

---

## ✒️ Ponctuation : jamais de tiret cadratin

**Le tiret cadratin (U+2014, le tiret long) est interdit dans tout le dépôt.** Nulle part :
ni dans les textes affichés, ni dans les commentaires, ni dans les noms de tests, ni dans
les fichiers `.md`. Ce document lui-même ne le contient pas, d'où la notation `U+2014`.

C'est le marqueur le plus reconnaissable d'un texte écrit par une IA. Il n'a pas sa place
dans ce projet, y compris là où l'utilisateur ne le voit pas : un dépôt qui en est truffé
se lit comme du code généré.

### Par quoi le remplacer

Il sert presque toujours à séparer deux idées. En français, la virgule fait le même travail.
Quand elle ne convient pas, choisir selon le sens :

| Usage | Remplacer par | Exemple |
|---|---|---|
| Incise, apposition, rupture | **virgule** | `Optionnel, ajoutez le coût` |
| Introduit une explication, une énumération, une définition | `:` | `Étage 3 : 3 gorgées` |
| Incise appariée (un tiret de chaque côté) | virgules encadrantes, ou parenthèses | `Le cas nominal, « tout retourner », doit coûter un geste` |
| Séparateur de colonnes dans une liste alignée | `:` | `EXPO_PUBLIC_SUPABASE_URL : Settings > API` |
| Plage de dates | `-` (trait d'union) | `12 mars - 18 mars` |
| Placeholder « pas de données » | `-` (trait d'union) | `value={sips > 0 ? format(sips) : '-'}` |

### Ce qui reste autorisé

Le trait d'union `-` (mots composés, plages), le deux-points, le point-virgule et le point
médian `·` (séparateur visuel déjà utilisé dans l'app, ex. `Étage 1 · 1 gorgée`).

### Vérifier avant de livrer

```bash
grep -rn "$(printf '\xe2\x80\x94')" --include=*.ts --include=*.tsx --include=*.mts \
  --include=*.sql --include=*.md . | grep -v node_modules
```

Cette commande doit ne rien renvoyer. Le motif est construit à partir des octets UTF-8 du
caractère, pour deux raisons : ce fichier ne contient donc pas le caractère qu'il interdit,
et la commande se cherche elle-même sans se trouver. Ne pas utiliser `grep -P "\x{2014}"` :
il échoue en locale non UTF-8, ce qui est le cas du Git Bash de ce poste.

---

## 🧹 Ce qu'il ne faut jamais faire

| ❌ Interdit | ✅ À faire à la place |
|---|---|
| `supabase.from('...')` dans un composant ou un store | Une RPC, enveloppée dans `lib/api.ts` |
| Renvoyer une carte cachée avec un booléen de visibilité | Omettre le champ `card` |
| Ajouter un abonnement Realtime sur `cards`, `guesses`, `claims` | Le signal `games.state_version` et un refetch |
| Trancher une règle de jeu côté client | La trancher dans une RPC, le client affiche le verdict |
| Modifier une règle dans `lib/cards.ts` sans toucher `0003_deck.sql` | Modifier les deux miroirs et leurs tests |
| `revoke execute ... from anon, authenticated` | `revoke execute ... from public` |
| Éditer une migration déjà appliquée | Ajouter la migration suivante |
| Couleur ou espacement en dur | `theme/` |
| API `Animated` de base | `react-native-reanimated` |
| `any` | `unknown` plus type guard |
| Import relatif remontant (`../../`) | Alias `@/` |
| Tiret cadratin U+2014, le tiret long (n'importe où) | Une virgule, ou `:` selon le sens |
| Annoncer un test vert sans l'avoir exécuté | Lancer `npm test` et `npm run typecheck`, et dire clairement ce qui reste non vérifié |
| Démarrer Docker ou Docker Desktop | Écrire les assertions, donner la commande, laisser l'utilisateur lancer |

---

## 🔁 Workflow de génération

1. **Situer** le changement : règle de jeu (les deux miroirs), état partagé (`lib/types.ts` plus
   `get_game_state`), ou pure présentation.
2. **Écrire la migration** si le serveur bouge, et ses assertions dans `01_flow.sql`.
3. **Aligner** `lib/types.ts` avec ce que renvoie réellement la RPC.
4. **Implémenter** l'UI avec les tokens de `theme/`, animation et haptique si interactif.
5. **Vérifier** ce qui est vérifiable sans Docker : `npm run typecheck`, `npm test`, et
   `npx expo export --platform web` si le graphe de dépendances a bougé.
6. **Passer la main** pour le reste : proposer la suite SQL et le test dans Expo Go, en
   listant précisément ce qui n'a pas été exécuté.
7. **Signaler** toute dépendance à installer (`npx expo install ...`).
