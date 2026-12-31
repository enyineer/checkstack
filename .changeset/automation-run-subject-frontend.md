---
"@checkstack/automation-frontend": minor
---

The target picker of an outcome condition offers **This run's system** as its first choice (never on triggers), and the condition reads as a sentence such as "This run's system is in maintenance" or "All of this run's systems are in maintenance". It is disabled, with the reason, when no trigger of the automation is about a system and no "Set this run's system" step runs before the condition (the same rule as the save warning). The condition card gets **If the run has no system: Fail / Pass / Stop the run**, and the preview shows what it resolved to in the selected example run. A new **Set this run's system** building block makes the run about the systems of an earlier step's output or a list of ids.
