# Squadron strategies

`bgs.json` holds every strategy the Squadron page suggests: the words, how urgent each is, the
strategies for each faction state, and the thresholds that can be tuned. Change or add strategies
there; no code change is needed. `catalogue.ts` checks the file when the site loads and when
`npm test` runs, and names any mistake and where it is.

The text is summarised in our own words from Cmdr Purrfect's
[Complete BGS Guide](https://sinc.science/bgsguide.pdf) (CC BY-NC-SA 4.0): paraphrase, never copy.
Update `source.version` when the guide's rules change.

## Parts

| Key               | What it holds                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source`          | The guide the strategies follow, credited on the page                                                                                                                                                                                                                                                                                                                                                   |
| `thresholds`      | `retreatWatch`: influence below which a faction counts as near Retreat (0.05 = 5%); the home page warns of the squadron's factions under it. `expansionWatch`: influence above which the home page warns that an enemy faction is nearing Expansion (0.65 = 65%; Expansion starts above 75%). `lockRange`: how close (in influence) a faction must be to an enemy to be steered into a conflict with it |
| `conflictNames`   | How `war`, `civilwar` and `election` read in titles                                                                                                                                                                                                                                                                                                                                                     |
| `conflictActions` | What wins days: `war` (also used for civil wars) and `election`                                                                                                                                                                                                                                                                                                                                         |
| `general`         | Shown once above a faction's systems: what helps (`supported`) or hurts (`enemy`) it anywhere                                                                                                                                                                                                                                                                                                           |
| `situations`      | One strategy per situation the code detects (below), for each side                                                                                                                                                                                                                                                                                                                                      |
| `states`          | Strategies by faction state, for each side, keyed by the state as the API sends it (`boom`, `civilunrest`, `infrastructurefailure`...). A state with no entry gets none; add one to cover it. Conflict states are handled by the conflict situations                                                                                                                                                    |
| `system`          | The sentences of the per-system plan: lock partners for an enemy, close rivals for a supported faction, and what to say when there are none                                                                                                                                                                                                                                                             |

The game's fixed rules (Retreat under 2.5%, Expansion over 75%, conflicts above 7% and within 2
points) live in `src/utils/warnings.ts`, shared with the rest of the site.

## A strategy

```json
{
  "urgency": "soon",
  "title": "Make the most of its state: {state}",
  "actions": [
    "A line always shown.",
    { "text": "Shown only for a Criminal faction.", "if": ["criminal"] },
    { "text": "Shown unless it controls the system.", "unless": ["controls"] }
  ]
}
```

- `urgency`: `urgent` (act this tick), `soon` (the next few days) or `routine`. Systems are sorted by
  their most urgent strategy.
- Conditions (`if`: all must hold; `unless`: none may): `criminal` (the faction's government is
  Criminal), `native` (named after the system), `controls` (controls the system),
  `opponentSupported` and `opponentEnemy` (its conflict opponent is on the user's lists).
- A line that fills to nothing is left out.

## Situations

| Side      | Situation                             | When                                                   |
| --------- | ------------------------------------- | ------------------------------------------------------ |
| both      | `conflict-active`, `conflict-pending` | It is in, or about to be in, a war or election         |
| both      | `retreat-active`                      | It is in Retreat (pending or active), and isn't native |
| supported | `retreat-risk`                        | Under 2.5%, not native                                 |
| both      | `retreat-near`                        | Under `retreatWatch`, not native                       |
| supported | `expansion-ready`                     | Over 75% and not expanding                             |
| supported | `build`                               | Nothing urgent and no active conflict                  |
| enemy     | `native-low`                          | Native and under `retreatWatch`                        |
| enemy     | `reduce`                              | Nothing urgent                                         |

A new kind of situation needs code in `src/utils/squadron.ts` to detect it, and its name added to
`SITUATIONS` in `catalogue.ts`.

## Placeholders

Situations and states: `{faction}`, `{influence}`, `{state}`, `{conflict}` (war, civil war,
election), `{opponent}`, `{opponentLabel}` (the opponent, with "your faction" or "also on your enemy
list"), `{score}`, `{stake}`, and `{conflictActions}` on a line of its own (becomes the conflict's
actions, several lines).

System sentences: `{faction}`, `{influence}`, `{partner}`, `{partnerLabel}`, `{moves}`, `{kind}`
and `{Kind}` (a war, an election...), `{rival}`, `{rivalInfluence}`, `{lockRange}` (in points).
