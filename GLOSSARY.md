# Liar's Dice

The "Common Hand" version of liar's dice, played with poker dice: all players pass around one set of five dice.

## Language

**Game**:
A series of **Rounds**, played until only one player has **Counters** left. That player is the winner.
_Avoid_: Match

**Session**:
The group of players gathered under one game link, and the **Games** they play there one after another.
_Avoid_: Room, lobby

**Host**:
The player who starts each **Game**: the one who created the **Session**, until they disconnect and the role passes to the next connected player.
_Avoid_: Admin, owner

**Round**:
The run of **Turns** that ends with a **Challenge**, or is cancelled when the **Host** removes a player it depends on. A player away for a whole **Round** after the one they dropped in is dropped as if removed.

**Turn**:
One player's go within a **Round**.

**Hand**:
The poker dice ranking that the five dice actually show.

**Announcement**:
The **Hand**, with its faces and any **Kickers** named, that a player claims the dice show, which may be a lie. Within a **Round**, each one must rank higher than the one before.
_Avoid_: Bid, declaration

**Kicker**:
A leftover die: one of the dice that is not part of the **Hand**. Within a Hand type, Kickers rank after the Hand's faces, highest first. An **Announcement** may name them; each one it does not name counts as a nine.
_Avoid_: Side die

**Accept**:
To take the hidden dice from the previous player without a **Challenge**.

**Challenge**:
The next player's refusal to believe an **Announcement**, which reveals the dice. If the **Hand** ranks lower than the **Announcement**, the announcer loses a **Counter**; otherwise the challenger does.
_Avoid_: Call

**Reroll**:
Throwing some of the dice again after **Accepting** them, as an **Open roll** or a **Hidden roll**.

**Open roll**:
A **Reroll** of one die whose result everyone sees.

**Hidden roll**:
A **Reroll** of one or more dice at once. Everyone knows how many; only the player who threw sees the results.

**Counter**:
A token a player loses to the **Pot** for being on the wrong side of a **Challenge**. A player with none left is out of the **Game**.
_Avoid_: Chip, life, point

**Pot**:
Where lost **Counters** go.

**Observer**:
A player who has joined a **Game** in progress and watches, seeing only what every player sees, until the current **Round** is complete. Then they are seated last in the play order with **Counters**. The **Host** can remove an Observer, who can then join again only as someone new.
_Avoid_: Spectator, queue
