# Table design

The screens are one late-night bar table, as the [first-release document](first-release.md) asks: dark worn wood lit from the top left, ivory dice in a leather-lined tray, a leather dice cup, brass Counters and brass plates for buttons, ivory paper for fields and notes, and a chalkboard for the scoreboard. Terms are in [GLOSSARY.md](../GLOSSARY.md).

## Rules for changing it

- Readability wins where it conflicts with the theme. Every text and control colour in `src/App.vue` meets WCAG 2.2 AA against the background it sits on. Where that is the wood, check against its lightest part, about `#49301c` under the lamp. axe-core cannot measure contrast on a background image, so check new colour pairs by hand. The pairs as built:

  | Foreground | Background | Ratio |
  | --- | --- | --- |
  | Text `#f3e6c8` | Wood `#49301c` | 9.85 |
  | Brass text and headings `#ebcd82` | Wood `#49301c` | 7.89 |
  | Text, and brass marks | Current-turn row `#5d4224` | 7.47, 5.99 |
  | Refusals `#ffb3a3` | Wood `#49301c` | 7.10 |
  | Ink `#1e1208` | Brass button and code plate `#d6ad55` | 8.70 |
  | Disabled button text `#f3eadb` | `#6d604e` | 5.13 |
  | Ink `#1e1208` in fields and notices, invalid border and banner `#8a1611` | Ivory paper `#f6ecd6` | 15.62, 8.12 |
  | Chalk `#f1efe6` | Chalkboard `#222927` | 12.89 |
  | Text | Leather tray `#4c2319`, chosen die `#623923` | 10.86, 7.97 |
  | Focus ring `#fff3d1` | Wood, leather | 11.02, 12.16 |
  | Button edge `#d6ad55`, ivory field `#f6ecd6` | Wood `#49301c` | 5.79, 10.38 |
  | Chosen die border `#d6ad55` | Leather tray `#4c2319` | 6.38 |

- No ordinary app cards, gradient buttons or glows. A part of a screen is a thing on the table (tray, plate, paper, chalkboard) or text on the wood. Brass inlay lines separate sections.
- Pictures are decoration, with empty `alt`: the text next to them says the same. A die shown on its own is the exception and carries its face name as `alt`. A die the player can choose to Reroll keeps empty `alt`, as its checkbox label names the face.
- Nothing may need sideways scrolling with eight players on a 375px wide screen (`tests/browser/table.spec.js`).

## Artwork

All of it was drawn for this project as SVG by hand, in `src/assets/table/`. No third-party artwork or fonts are used: text uses the device's own fonts.

| File | What |
| --- | --- |
| `nine.svg`, `ten.svg`, `jack.svg`, `queen.svg`, `king.svg`, `ace.svg` | Ivory poker dice, faces 9 to A, with engraved ink |
| `cup.svg` | Leather dice cup, mouth down, stitched |
| `counter.svg` | Brass Counter |
| `wood.svg` | Seamless wood grain and wear, generated with SVG noise filters |

`src/assets/logo.png` is from the original project and is not shown on any screen.

## Moments and sound

Short physical moments play on every device, over the middle of the screen (`src/components/TableMoment.vue`). Which change of the Game shows which moment is in `src/table-moments.js`.

| Moment | When | Length |
| --- | --- | --- |
| The cup rattles and slams down | The starter's throw, and each Hidden roll | 1.1 s |
| A die tumbles to a stop, showing its face | Each Open roll | 1 s |
| The cup lifts slowly | A Challenge | 2 s |
| A brass Counter drops into the Pot, once the cup is up | A Challenge | 1.45 s from the Challenge |

- None of them slows play: they let every click and tap through, and only show what the text of the Round already says. They are hidden from screen readers.
- Each plays to its end: a moment that comes sooner, as when the next starter rolls right after a Challenge, plays alongside it, and a change of screen, as when the Host plays again right after the last Challenge, does not stop it. `src/App.vue` plays them for that reason.
- A device that asks for reduced motion gets each moment without movement: it only shows and fades.
- Each player can mute the sounds with "Mute sounds" on the Game screen. Their browser keeps the choice.
- No background music or ambience.

All the sounds were made for this project. `src/sound.js` puts each one together from noise and tones with the Web Audio API when it plays, in time with its moment, so there are no sound files. A browser plays sound only after the player has touched the page or pressed a key on it, so a page that was just opened or reloaded stays silent until then.

## Screens

Phone-size screenshots (375px wide) of each screen are in [`screens/`](screens/), taken from the production build with real dice. They show the design when issue #45 was done and are not kept up to date.
