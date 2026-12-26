---
"@checkstack/automation-backend": minor
---

Evaluate outcome conditions. An `{ outcome: { id, target, config?, match, for? } }` condition now works anywhere a condition does (top-level conditions, `choose`, condition steps, `wait_until`): the target is resolved with the automation's run-as service account, the outcome's instances are read from their durable state, and `match: any` passes when at least one readable member holds, `match: all` when every readable member holds (an empty target fails). `for` checks how long the outcome has held. A condition that cannot be read (unknown outcome, no service account, more than 500 instances) blocks the run or fails the step instead of guessing. Explanations show how many members hold, the membership source and up to 10 failing members with their state, and a failed condition step records the outcome it read. A `wait_until` on an outcome condition wakes on any change of the outcome's entity kind. `validateDefinition` checks the outcome id, the target dimensions, `for` and the parameters.

State and scale: the snapshot lives only in the run's scope (persisted with the run state like `health.*`) and is re-read from the target providers and each kind's durable state at run start, resume, the pre-run gate and every wait re-evaluation, so every pod gets the same answer; nothing is cached or duplicated.
