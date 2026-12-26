# First playable release

Status: agreed on 2026-12-11. Terms are defined in [GLOSSARY.md](../GLOSSARY.md). This describes the target, not what the code does today.

## Scope

- Played in the browser, with nothing to install. Designed for phones first (current Safari on iPhone, Chrome on Android), and works in current desktop browsers.
- Two to eight players, each on their own device, joining over the internet from the same room or from different places.
- The interface is in English.
- It replaces the current shared-screen game.

Not included

- A shared-screen mode.
- Built-in chat or voice. Players talk in person or on a call they set up themselves.
- Accounts, passwords or a public list of sessions.
- Turn timers.
- Anything kept after a session ends.

### Joining and starting

- A player creates a session by typing a name, and gets a link containing a short game code. Names are unique within a session, ignoring case and surrounding spaces. The name "You" is refused in any case, as each screen calls its own player that.
- Others join by opening the link, or entering the code on the front page, and typing a name. Anyone with the link or code can join, up to eight players.
- Everyone who has joined sees the waiting list.
- The host starts the game once at least two players have joined.
- Anyone with the link or code can also join a game in progress, as an observer (see "Joining a game in progress"). The limit of eight players still holds.
- Play order ("clockwise") is the order players joined, shown on every screen.

### Disconnecting

- A disconnected player keeps their seat. Reopening the link in the same browser restores it, with the same counters and, on their turn, the same dice.
- The game waits for them, and others see that they are disconnected.
- A disconnected player who is not the one the game is waiting for keeps their seat, counters and games won through the round they dropped in and the whole round after it. If they are still away when that second round ends, they are dropped as if the host had removed them. Every device shows a line saying who was dropped and why, and the player sees the reason if they return. There is no timer: when the game is waiting for them, only the host's removal frees it.
- The host can remove a disconnected player, who is then out of the game. If it was that player's turn, including before they accept, or their announcement was waiting for an answer, the round is cancelled, nobody loses a counter, and the next player starts a new round.
- If the host disconnects, the next connected player in play order becomes host. A returning host does not get the role back.
- The host can also remove a disconnected player from the waiting list.
- Removing a player, or dropping one as above, also removes their counters and games won, and their line leaves the scoreboard. They can come back only as a new player, as an observer.
- If a removal leaves only one player with counters, that player wins.
- A session ends after an hour with nobody connected.

### Hosting

- The release includes putting the game online at a public address.
- It runs on an UpCloud server managed with Coolify. The server has room for other sites and games, but adding them is not part of this release.
- The project owner creates and pays for the UpCloud account, and any domain name.
- Sessions live only in the server's memory. A restart or update ends games in progress and their scoreboards.
- Until a challenge, hidden dice are sent only to the device of the player entitled to see them.

## Design

- Direction: a late-night bar table, with dark worn wood, a leather dice cup, ivory dice and brass counters. It should feel physical and atmospheric, and the cup lifts on a challenge.
- It must not look like generic AI-made design.
- No mock-up approval is needed before building the screens.
- Short physical moments with sound: the cup rattles and slams down on a hidden roll, a die tumbles on an open roll, the cup lifts slowly on a challenge, and a brass counter drops into the pot. None of them slows play.
- No background music or ambience. Each player has a mute button, and animations are reduced when the device asks for reduced motion.

### Accessibility

The interface meets WCAG 2.2 level AA. The table theme gives way where the two conflict. Screen reader text follows the same secrecy as the screen: it never reveals hidden dice to a player who may not see them.

## Rules

### Hands

Highest first:

1. Five of a kind
2. Four of a kind
3. Full house (three of a kind and a pair)
4. High straight (2, 3, 4, 5, 6)
5. Low straight (1, 2, 3, 4, 5)
6. Three of a kind
7. Two pair
8. One pair
9. Highest single number

The dice show 9, 10, J, Q, K and A, standing for 1 to 6.

- An announcement names the hand type and the faces that make it: the face for one pair and for three, four or five of a kind; both faces for two pair; the three and then the pair for a full house; the highest face for highest single number. Straights need no face.
- An announcement may also name the leftover dice (kickers), highest first: up to three for one pair, two for three of a kind, one for two pair or four of a kind, and four after the highest for highest single number. Full house, straights and five of a kind have none. A leftover die that is not named counts as a 9, so "three tens, queen" and "three tens, queen, 9" are one announcement, and the app offers only the shorter form.
- A leftover die cannot change the hand type: it cannot repeat a face of the hand or another leftover die ("three tens, ten" would be four tens), lie above the highest single number, or make a straight.
- Hands of the same type are ranked by those faces, in the order given (for two pair, the higher pair first), then by the leftover dice, highest first. For example, lowest first: three tens; three tens, queen; three tens, queen, jack; three tens, king, 9. On a challenge, the real dice's leftover dice count the same way.
- Nothing ranks above five aces, so that announcement can only be challenged.

### Setup

- Each player starts with the same number of counters. The host picks 1 to 10 before starting; the default is 3.
- For the first round, the app rolls five dice for every player. The highest hand starts, and ties for highest are rolled again. Here leftover dice do not count: two pairs of kings tie.

### A round

- The first player rolls the dice, looks at them in secret and announces a hand, truthfully or not. They get no reroll.
- The next player accepts or challenges. Until they accept, the announcer can still see the hidden dice.
- On accepting, that player alone sees the hidden dice, may reroll any of the dice or none, and must announce a higher hand than the previous one. There are two ways to reroll:
  - Open roll: pick one die and roll it where everyone sees the result. This can be repeated with other dice.
  - Hidden roll: choose a number of dice and throw them at once. Everyone is told how many; only the player sees the results.
- Each die can be thrown once per turn. Open and hidden rolls can be mixed in any order until the player announces, and everyone sees each throw as it happens.
- An open-rolled die stays face up for everyone until the round ends or a hidden roll includes it. A later player may keep it, open-roll it again or include it in a hidden roll.
- The app offers only announcements that rank higher than the previous one. The actual dice never limit the choice.
- On a challenge, the dice are revealed. If they rank lower than the announcement, the announcer puts a counter in the pot. If they rank equal or higher, the challenger does.
- The revealed dice and the result stay on every screen until the next round's starter rolls.
- The challenger starts the next round. If the challenger is now out, the next player in order with counters starts it.

### Joining a game in progress

- A removed or dropped player, or anyone new with the link or code, joins a game in progress as an observer. They see what every player sees and never hidden dice. They are listed as watching on every device.
- The host can remove an observer, connected or not. They no longer watch and are told why, also when they reopen the link or, if they were away, when they join again by code. They can join again only with a name, as anyone new, and the host can remove them again.
- They are seated only when the round in progress is complete, last in play order, from the next round.
- They get as many counters as the lowest count among players who still have counters, disconnected players included, worked out when they are seated. These counters are new; the pot is unchanged.
- A player who is out stays out until "Play again".
- A returning player keeps their old name if it is free; if not they must choose another. Their games won start at zero.
- Seated players, including those out, and observers together never exceed eight; a ninth person is refused.
- Someone who joins after the last challenge, before "Play again", goes straight to the waiting list.

### End of a game

- A player who loses their last counter is out. They can keep watching, seeing only what every player sees. A host who is out stays host.
- The last player with counters wins, and every screen names the winner.
- The host can press "Play again", which returns everyone still connected to the waiting list with the same link. New players can join, and the host can change the starting counters.
- A scoreboard shows games won by each player in the session, in the waiting list and on the winner screen. A player who joins later starts at zero.

## Acceptance checks

Run these against the public address, with at least one iPhone, one Android phone and one desktop browser. Checks that need particular dice can be run with controlled dice outside the public site.

Joining and starting

- [ ] A session can be created, and others can join it both by link and by code.
- [ ] A name already in use in the session is refused, and so is "You" in any case.
- [ ] Every device shows the same waiting list and play order.
- [ ] The host cannot start alone. A ninth player cannot join.
- [ ] The counter choice offers 1 to 10 and starts at 3.
- [ ] The opening roll-off gives the first turn to the highest hand, and a tie for highest is rolled again.

A round

- [ ] The opening player gets one hidden throw of all five dice and no reroll.
- [ ] The announcer sees the hidden dice until the next player accepts, and not after.
- [ ] Only the player entitled to the hidden dice sees them, also when inspecting what another device receives.
- [ ] An open roll shows its result on every device. A hidden roll shows only how many dice were thrown.
- [ ] A die cannot be thrown twice in one turn.
- [ ] An open die stays face up on the next turn, and is hidden again after a hidden roll.
- [ ] A player can announce any hand that ranks higher than the previous announcement, whatever the dice show (three kings while holding two nines).
- [ ] An announcement that does not rank higher than the previous one cannot be made. After five aces, only a challenge is possible.
- [ ] Ranking is right for every hand type, including same-type comparisons by face and then by leftover dice.
- [ ] A player can name the leftover dice of an announcement, one at a time, and is offered only those that keep the hand type and rank higher than the previous announcement.
- [ ] A challenge takes a counter from the announcer when the dice rank lower, and from the challenger when they rank equal or higher.
- [ ] The revealed dice and result stay on every device until the next starter rolls.
- [ ] The challenger starts the next round, or the next player in order if the challenger is out.

Ending

- [ ] A player with no counters is skipped, can watch, and never sees hidden dice.
- [ ] A full game with eight players ends with one winner named on every device.
- [ ] "Play again" keeps the link and the scoreboard, admits new players, and the scoreboard counts the next win.

Design and accessibility

- [ ] Each of the four physical moments plays with sound. Mute silences them, and the reduced motion setting reduces the animations.
- [ ] Every screen is checked against WCAG 2.2 AA, with an automated checker and by hand.
- [ ] A full round can be played with the keyboard only, and with VoiceOver on iPhone and TalkBack on Android: turns, announcements, open dice and results are read out.
- [ ] Nothing is conveyed by colour, sound or animation alone.

Disconnecting

- [ ] Reloading or locking a phone and returning restores the seat, counters and dice.
- [ ] The host can remove a disconnected player, and the game continues by the rules above.
- [ ] When the host disconnects, another player can act as host, and keeps the role when the first one returns.
- [ ] The host can remove a disconnected player from the waiting list.
- [ ] The host can remove an observer, who is told why, leaves the watching line on every device, and on reopening the link can join again only as a new observer.
- [ ] A removed player is an observer on returning, with zero games won, and is seated last when the round is complete, with the lowest count among players who still have counters.
- [ ] A disconnected player who is not blocking the game is dropped at the end of the round after the one they dropped in, with a line on every device. One who is blocking is dropped only by the host.
- [ ] Someone joining a game in progress watches until the round is complete and never sees hidden dice; a ninth person is refused.
- [ ] A removal that leaves one player with counters makes that player the winner.
- [ ] A session with nobody connected for an hour has ended.
