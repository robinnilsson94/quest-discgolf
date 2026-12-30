# Discgolf i VR: par 3-bana

En kort discgolfbana för Meta Quest, i webbläsaren (WebXR). Nio par 3-hål på 27–57 meter och en äng för att träna på att kasta långt. Backhand och forehand, tre discar och riktig discflykt.

## Spela

1. Öppna sidan i Quests webbläsare och tryck **Spela i VR**.
2. Spänn fast handledsremmen och se till att du har gott om plats.
3. **Håll in greppet** för att ta en disc. **Svinga snabbt och släpp** greppet när handen går som fortast.

| Knapp | Gör |
| --- | --- |
| Grepp eller avtryckare | Håll och släpp discen |
| Spak i sidled | Byt mellan putter, midrange och driver |
| A eller X | Meny, även Lämna VR |
| B eller Y | Kasta om (rundan räknas då inte som rekord) |

Utan headset: dra uppåt över bilden och släpp. `F` byter mellan backhand och forehand, `1`–`3` disc, `B` kastar om, `T` går till och från kastängen.

## Hur kastet räknas

Discen får precis den fart som handen hade, utan dold förstärkning. För 50 meter behövs ungefär 65 km/h i handen (18 m/s). Farthjälp finns som ett synligt val. Efter varje kast visar tavlan fart, spinn, höjd, nos, hyzer, fartkurvan och ett råd. Se [docs/physics.md](docs/physics.md).

Banan är inspirerad av små par 3-banor som Järva DiscGolfPark Junior. Hålens lägen är egna och ingen kopia av en verklig bana.

## Utveckla

```sh
npm install
npm run dev
npm test
npm run build
```

- `src/physics` flykt, träd, mark, korg och kedjor
- `src/game/swing.ts` svingmätning, `src/game/game.ts` spelflöde, `src/game/round.ts` poäng
- `src/world/holes.ts` hålen, `src/world/layout.ts` terräng och träd

Varje push till `main` publiceras av GitHub Pages när det är påslaget (Settings, Pages, Source: GitHub Actions). Modeller, texturer och ljud har fria licenser, se [docs/licenses](docs/licenses).
