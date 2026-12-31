# Discgolf i VR

Discgolf för Meta Quest, i webbläsaren (WebXR). Två banor: en liten med nio par 3-hål på 27–57 meter, och Järva 18 med 18 hål, par 56 och 1 774 meter. Dessutom en äng för att träna på att kasta långt. Backhand och forehand, tre discar och riktig discflykt.

## Spela

1. Öppna sidan i Quests webbläsare och tryck **Spela i VR**.
2. Spänn fast handledsremmen och se till att du har gott om plats.
3. **Håll in greppet** för att ta en disc. För forehand: vänd handflatan uppåt, så byter discen grepp i handen. **Svinga snabbt och släpp** greppet när handen går som fortast.

| Knapp | Gör |
| --- | --- |
| Grepp eller avtryckare | Håll och släpp discen |
| Spak i sidled | Byt mellan putter, midrange och driver |
| A eller X | Meny, även Lämna VR |
| B eller Y | Kasta om (rundan räknas då inte som rekord) |

Utan headset: dra uppåt över bilden och släpp. `F` byter mellan backhand och forehand, `1`–`3` disc, `B` kastar om, `T` går till och från kastängen.

## Hur kastet räknas

Discen får precis den fart som handen hade, utan dold förstärkning. För 50 meter behövs ungefär 65 km/h i handen (18 m/s). Farthjälp finns som ett synligt val. Efter varje kast visar tavlan fart, spinn, höjd, nos, hyzer, fartkurvan och ett råd. Se [docs/physics.md](docs/physics.md).

## Banorna

**Par 3-banan** är inspirerad av små banor som Järva DiscGolfPark Junior. Hålens lägen är egna.

**Järva 18** följer Järva DiscGolfPark i Stockholm. Längder och par är de korta teernas på [UDisc](https://udisc.com/courses/jaerva-discgolf-park-xgc5). Tee, korgar, skog och stigar är placerade med ögonmått efter flygfoton. Klubbhusets och toppens lägen kommer från © OpenStreetMap contributors (ODbL). Vilken tee som hör till vilket hål, och hur höga backarna är, är en tolkning. Banan är ingen officiell kopia och har inget samband med parken.

## Utveckla

```sh
npm install
npm run dev
npm test
npm run build
```

- `src/physics` flykt, träd, mark, korg och kedjor
- `src/game/swing.ts` svingmätning, `src/game/game.ts` spelflöde, `src/game/round.ts` poäng
- `src/world/site.ts` det som är gemensamt för banorna, `src/world/par3.ts` och `src/world/jarva.ts` hål, terräng och träd. En ny bana läggs till i `COURSES` i `src/world/index.ts`

Varje push till `main` publiceras av GitHub Pages när det är påslaget (Settings, Pages, Source: GitHub Actions). Modeller, texturer och ljud har fria licenser, se [docs/licenses](docs/licenses).
