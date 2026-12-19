# Navigation and IA design techniques for complex B2B / developer-tool apps: evidence base

Scope note: Research covered NN/g, Atlassian's published navigation redesign, design-system guidance (Carbon, Polaris, Dynatrace), Linear/GitHub docs, OOUX material, and vendor survey data on alert fatigue. About 19 tool calls. Many NN/g findings were read through search-result excerpts rather than full-page fetches, so treat exact wording as close paraphrase. Peer-reviewed CHI evidence specific to B2B nav was not found within the budget (see Gaps).

## 1. Object-oriented UX / entity-centric (noun-first) vs task-centric (verb-first); hub-and-spoke

### Takeaway
OOUX says to define the system's objects first and build navigation around them, with tasks expressed as actions on objects. The evidence is practitioner method and case experience, not controlled studies. In this research no published usability study compared noun-first and verb-first navigation head-to-head.

### Cited findings
- Sophia Prater (InfoQ interview): traditional UX is flow-based and thinks about the verbs; "it's way easier to figure out the verbs in a system if you've already defined the nouns", and you then iterate between the two. — [InfoQ podcast](https://www.infoq.com/podcasts/object-oriented-ux-sophia-prater/)
- OOUX summaries state the rules of thumb that "navigation is centered around objects—nouns, not verbs" and that objects are the primary representations in the UI. These are secondary sources, not Prater's own writing on navigation. — [LogRocket OOUX](https://blog.logrocket.com/ux-design/object-oriented-ux-ooux/); [UX Planet](https://uxplanet.org/object-oriented-user-experience-design-the-power-of-objects-first-design-approach-e65e07488a00)
- A Prater slide deck: "Actions (verbs) performed on the objects comprise the tasks." — [Speaker Deck OOUX workshop](https://speakerdeck.com/sophiavux/object-oriented-ux-workshop)
- Prater developed OOUX as a UX designer at CNN. — [InfoQ](https://www.infoq.com/podcasts/object-oriented-ux-sophia-prater/)
- UX Mastery contrasts object-focused and task-focused design as the two basic approaches. — [UX Mastery](https://uxmastery.com/object-focused-vs-task-focused/)
- Atlassian's interviews found that users had trouble locating work across products, a recurring complaint. This is a cross-object findability problem that a tool-silo IA makes worse. — [Atlassian, Dec 17 2024](https://www.atlassian.com/blog/design/designing-atlassians-new-navigation)

### Inferences
- For Checkstack, the "system" is the obvious central object. Health checks, SLOs, incidents, streams and dependencies are child objects or relationships. That favours tabs on the system entity (A, B) as the primary lens for investigation.
- Pure hub-and-spoke (B) fails for objects that are not owned by one system: dashboards, status pages, automations, cross-system incidents, admin. These need a global, object-type-indexed home. OOUX is about objects, not one object, so OOUX supports "every object type gets an index page, and the system page links them" rather than "everything lives inside the system".
- Verb-first rails (A's "5 task verbs") go against OOUX. Verbs can still work as section labels when each verb maps cleanly to a set of objects, but verbs are harder to make mutually exclusive in a tree test (see section 9).

### Gaps
- No controlled study found that compares noun-first and verb-first navigation for success or time in B2B apps.

## 2. Vertical sidebar vs top nav; icon-only rails; two-level nav; collapsible groups

### Takeaway
Visible, left-aligned, labelled vertical navigation has the strongest support for apps with many sections. Hiding navigation roughly halves discoverability, and the effect is worse on desktop. Icon-only navigation is consistently found harmful unless the labels are visible. Atlassian's large-scale redesign moved product navigation from the top bar to the sidebar.

### Cited findings
- NN/g quantitative study (2015, 179 participants): hiding the main navigation cut discoverability almost in half, increased task time and raised perceived difficulty. The harm was greater on desktop than on mobile. — [NN/g Hamburger menus](https://www.nngroup.com/articles/hamburger-menus/); [NN/g desktop follow-up](https://www.nngroup.com/articles/find-navigation-desktop-not-hamburger/); [methodology](https://www.nngroup.com/articles/hidden-navigation-methodology/)
- In the same study, salience mattered on desktop. A bigger, higher-contrast menu with a clear "Browse" label performed better than an inconspicuous hidden menu. — [NN/g desktop follow-up](https://www.nngroup.com/articles/find-navigation-desktop-not-hamburger/)
- NN/g, "Left-Side Vertical Navigation on Desktop":
  - Left-side placement is likely to be noticed and scanned.
  - It scales to as many top-level items as needed.
  - It is familiar from apps such as Slack and Gmail.
  - The cost is a lower content-to-chrome ratio than horizontal nav.
  - Items should be left-aligned with front-loaded keywords. Centered text breaks scanning.
  - "Visible navigation is the gold standard" on desktop.
  — [NN/g vertical nav](https://www.nngroup.com/articles/vertical-nav/); [video](https://www.nngroup.com/videos/vertical-navigation/)
- NN/g, icon usability: labels should be visible at all times without interaction, and are "particularly critical" for navigation icons. Hover-only labels add interaction cost and fail on touch. Most icons have no standard meaning, so text is needed. Only testing tells you whether a given icon works. — [NN/g icon usability](https://www.nngroup.com/articles/icon-usability/); [Icons need text labels video](https://www.nngroup.com/videos/icon-text-labels/)
- A secondary report says users correctly predicted the action of unlabelled, app-specific icons only 34% of the time. Not traced to the primary study. — [UserTesting blog](https://www.usertesting.com/blog/user-friendly-ui-icons/)
- Outlook's icon-only toolbar had poor usability, and adding text labels helped (secondary account). — [CXL](https://cxl.com/blog/icon-usability-testing/)
- Atlassian's new navigation (EAP October 2024; write-up December 17 2024):
  - **Method:** 16 Jira user interviews; a Chrome extension that enabled the new nav for 160 users across organizations, followed by ease-of-use testing and interviews; low-code prototype tests.
  - **Main structural change:** product navigation moved from the top bar to the sidebar. The top bar now holds universal actions (search, create).
  - **Customization:** users wanted to customize and hide sidebar items and to find frequent items faster, which led to Starred and Recent.
  - **Settings:** settings were hard to find at first but felt logical once found.
  - **Problems found in testing:** the collapse control's discoverability was a key issue, and 26px indentation caused truncation.
  - **Earlier failure:** the 2018 one-size-fits-all nav failed.
  - **Principles:** predictability, user control, progressive disclosure.
  — [Atlassian design blog](https://www.atlassian.com/blog/design/designing-atlassians-new-navigation)
- Atlassian then moved to a full-height sidebar (announced for December 2025). The stated reason was that the partial-height sidebar caused confusion and visibility issues when toggling. Community reaction was mixed. — [Atlassian Community](https://community.atlassian.com/forums/Navigation-Refresh-articles/A-full-height-sidebar-for-better-navigation/ba-p/3144347)
- Carbon UI shell: the left panel is secondary navigation below the header. Use it when there are more than 5 secondary items or when users switch between secondary items often. On small screens it collapses behind a hamburger. A "side rail" variant expands on hover or focus. — [Carbon UI shell left panel](https://carbondesignsystem.com/components/UI-shell-left-panel/usage/)
- Shopify app navigation (s-app-nav) supports only one level of link children, so nested sections must be flattened. Legacy Polaris advised sidebar placement, sentence case and grouping with sections. — [Shopify migration docs](https://shopify.dev/docs/apps/build/app-home/migrate-from-polaris-react/navigation); [Polaris v9 README](https://unpkg.com/@shopify/polaris@9.14.0/src/components/Navigation/README.md)
- NN/g, local navigation: it can realistically support only 2-3 tiers before it intrudes on the content. Use breadcrumbs for deeper levels. — [NN/g local navigation](https://www.nngroup.com/articles/local-navigation/)

### Inferences
- **Direction A** (icon rail plus secondary panel): defensible only if the rail shows labels under the icons or the secondary panel is open by default. An icon-only rail with a collapsed panel is functionally hidden navigation, which the NN/g study links to roughly halved discoverability.
- **Direction C** (top bar, no sidebar): top bars run out of room with about 32 destinations. The pattern then needs dropdowns or mega menus, which demote categories (section 3). Atlassian moved away from top-bar product navigation after research.
- **Default-collapsed groups:** these are a form of hidden navigation. Applying the NN/g discoverability finding to them is an inference; no study tested collapsed sidebar groups specifically. Expect features in collapsed groups to be under-discovered. Persist the open/closed state and auto-expand the group that holds the current page.

### Gaps
- No controlled study found on "rail with labels under icons" vs a full sidebar.
- No direct study found on default-collapsed sidebar groups.

## 3. Mega menus and app launchers (Dynatrace, Google, Microsoft 365 waffle)

### Takeaway
Mega menus can work for large option sets because users recognize options instead of recalling them. Demoting main categories into any dropdown or launcher lowers discovery, though. Evidence for app-launcher findability in B2B tools is mostly anecdotal.

### Cited findings
- NN/g: mega menus are "an excellent design choice" for many options. Users see rather than remember. They support grouping and let users skip levels. Risks:
  - hover-intent ambiguity
  - small touch targets
  - problems for low-vision users
  - overstuffing ("just because you can put anything into them doesn't mean that you should")
  — [NN/g Mega menus work well](https://www.nngroup.com/articles/mega-menus-work-well/); [Mega menus gone wrong](https://www.nngroup.com/articles/mega-menus-gone-wrong/)
- NN/g: demoting main content categories into a dropdown makes the offerings harder to discover. — [NN/g menu design](https://www.nngroup.com/articles/menu-design/)
- Dynatrace (2023 new platform): apps live in a Dock "Apps" menu, browsable by category or searchable, plus customizable "launchpads".
  - **Partner feedback** described the change from a vertical menu to a menu spread across the page.
  - **User complaints** included the loss of the live problem count on the Problems app icon and missing links to API pages.
  — [Dynatrace docs, navigation](https://docs.dynatrace.com/docs/get-started/dynatrace-ui/navigation); [launchpads](https://docs.dynatrace.com/docs/get-started/dynatrace-ui/launchpads); [Dynatrace Community thread](https://community.dynatrace.com/t5/Open-Q-A/Latest-Dynatrace-Early-Feedback/m-p/211605)

### Inferences
- A launcher suits an extensible plugin catalog of rarely used tools. It should not hold the daily-use triage surfaces. The Dynatrace complaint about losing the problem count shows that status badges on persistent navigation carry information users depend on.

### Gaps
- No published findability numbers found for the Google or Microsoft 365 waffle launchers.

## 4. Command palettes (Cmd-K)

### Takeaway
No independent adoption study was found. Vendor data suggests that shortcut use is concentrated in a small power-user minority. GitHub tried to deprecate its palette for "low usage" and then reversed course. A palette is an accelerator on top of visible navigation, not a replacement for it.

### Cited findings
- Command AI (vendor): 64% of its users used at least one keyboard shortcut and 20% used shortcuts 10 or more times. Users with 99 or more shortcut executions are about 5% of users but account for about 90% of executions. The vendor sells shortcut tooling, so treat these numbers with caution. — [Command AI blog (2022)](https://command.ai/blog/selecting-keyboard-shortcuts-for-your-app)
- GitHub announced deprecation of its command palette in 2025, citing low usage. Critics noted it was a disabled-by-default preview. GitHub later reversed the decision, and the palette stays opt-in via Feature Preview. — [The Register, Jul 22 2025](https://www.theregister.com/2025/07/22/github_command_palette_backtrack/); [Neowin](https://www.neowin.net/news/github-customers-rejoice-as-command-palette-deprecation-is-delayed/)
- Academic: users often avoid keyboard shortcuts because recalling the right command is a higher-order cognitive task (recall rather than recognition). — [SciTePress 2019](https://www.scitepress.org/Papers/2019/84945/84945.pdf); [Hendy et al., GI 2010](https://www.cs.ubc.ca/~joanna/papers/GI2010_Hendy.pdf)
- Atlassian kept search and create as universal actions in the top bar, alongside the sidebar rather than instead of it. — [Atlassian](https://www.atlassian.com/blog/design/designing-atlassians-new-navigation)

### Inferences
- A palette needs the user to know the name of what they want. Visible navigation teaches those names. Every candidate direction should keep Cmd-K, but none can rely on it for discovery. That matters most for C (no sidebar).

### Gaps
- No independent, published palette adoption rate (for Linear, VS Code, Slack or others) was found.

## 5. Role-based workspaces and mode switches

### Takeaway
Modes cause "mode slips" when the current mode is not obvious, and they make cross-mode tasks costly. Role-based hiding is personalization, which NN/g says must keep user control and must not lock content away. Evidence supports making workspaces a default lens, not a hard partition.

### Cited findings
- NN/g on modes:
  - Modes are different interpretations of input depending on state.
  - Mode slips happen when users do not realize which mode is active, which violates heuristic 1 (visibility of system status).
  - Avoid modes where a slip can cause data loss or deletion.
  - Use clear mode names and labelled mode icons.
  - Quasimodes prevent slips but hurt discoverability.
  - Modes can also raise efficiency, so they are a tradeoff.
  — [NN/g Modes](https://www.nngroup.com/articles/modes/); [UI Modes and Modals video](https://www.nngroup.com/videos/ui-modes-modals/)
- NN/g: role-based display is personalization, meaning system-controlled. Example: an intranet that shows management features only to managers. Users rarely control these assumptions. Good personalization defines roles carefully, keeps content available to the role and retains user control. — [NN/g Customization vs personalization](https://www.nngroup.com/articles/customization-personalization/)
- NN/g: users show a strong bias toward getting things done rather than fiddling with preferences. Reserve customization for features with substantial benefit, and make the generic, uncustomized experience strong enough on its own. — [same](https://www.nngroup.com/articles/customization-personalization/)
- Atlassian: one-size-fits-all failed in 2018. The 2024 design balances shared patterns with per-product flexibility and user control over what is shown. — [Atlassian](https://www.atlassian.com/blog/design/designing-atlassians-new-navigation)

### Inferences
- **Direction D** (Operate / Build / Admin): an operator who finds a bad check during triage must switch to Build to fix it. That is a cross-mode task and a context loss. If D is chosen:
  - make the mode always visible
  - let deep links switch the mode automatically
  - allow editing in context (an "edit check" action on the system page) so users do not have to switch mode
- Permission-driven hiding fits the Admin area, where users truly lack access. It is risky for features users could use but have not discovered.

### Gaps
- No published usability studies were found for Salesforce app switching, Dynamics workspaces, the Azure portal or Figma Dev Mode within budget.

## 6. Unified inboxes and triage queues

### Takeaway
Triage inboxes work when items are actionable, owned and dismissable (Done, Snooze, Unsubscribe). With non-actionable volume they fail through alert fatigue. Industry surveys put non-actionable alerts at around 70%, with most engineers ignoring alerts at least sometimes.

### Cited findings
- Linear:
  - Triage is a team-level shared inbox for issues created by integrations or non-members.
  - Triage Responsibility assigns rotating owners (Business and Enterprise plans).
  - The personal Inbox has a Priority tab, selected by default since September 2026 and customizable by source or filter, plus Snooze.
  — [Linear Triage docs](https://linear.app/docs/triage?noRedirect=1); [Linear Inbox docs](https://linear.app/docs/inbox); [Priority inbox changelog, 2026-09-03](https://linear.app/changelog/2026-09-03-priority-inbox)
- GitHub's notification inbox is the triage surface.
  - It offers Done, Read and Unread. Done items are kept for 5 months.
  - GitHub advises clearing notifications by type in bulk and unsubscribing from noise.
  — [GitHub docs, managing notifications from your inbox](https://docs.github.com/en/subscriptions-and-notifications/how-tos/viewing-and-triaging-notifications/managing-notifications-from-your-inbox); [triage workflow](https://docs.github.com/en/enterprise-cloud@latest/subscriptions-and-notifications/tutorials/customizing-a-workflow-for-triaging-your-notifications)
- Survey reported by Carrier Management (2026):
  - 77% of on-call teams get at least 10 alerts a day.
  - 57% say fewer than 30% of alerts are actionable.
  - 83% ignore or dismiss alerts at least occasionally.
  — [Carrier Management, Apr 8 2026](https://www.carriermanagement.com/news/2026/04/08/286535.htm)
- NeuBird AI 2026 research (vendor): 70% of alerts need no action. 44% of organizations had an outage linked to an ignored or suppressed alert. — [IT Pro](https://www.itpro.com/uk/software/it-teams-are-battling-a-surge-in-outages-over-missed-critical-alerts)
- Splunk State of Observability 2025: 75% of UK IT teams reported outages from an ignored or suppressed alert. 15% (13% globally) admit deliberately ignoring or suppressing alerts. — [IT Pro](https://www.itpro.com/uk/software/it-teams-are-battling-a-surge-in-outages-over-missed-critical-alerts)
- A single team's 90-day sample: 70.6% of 18,749 alerts were non-actionable (anecdotal). — [DEV Community](https://dev.to/ant_ed4c32e7bb29a18/70-of-your-alerts-are-noise-and-theyre-burning-out-your-on-call-team-570m)

### Inferences
- **Direction C** (triage-inbox home): only viable if the inbox is deduplicated and grouped by system or incident, and has ownership, snooze and ack states. A raw feed of every anomaly, check failure and SLO burn reproduces the roughly 70% noise level.
- An inbox suits the "what needs me now" job. It does not replace navigating to an object.

### Gaps
- No peer-reviewed study was found on inbox-as-home for ops tools. The alert-fatigue numbers are vendor or self-reported surveys with inconsistent definitions.

## 7. Contextual tabs, breadcrumbs, scope pickers and "where am I"

### Takeaway
"You are here" cues are core orientation aids:
- highlighted navigation item
- breadcrumbs
- page headings
Breadcrumbs supplement global and local navigation but do not replace it. Local navigation should stay at 2-3 tiers. Do not mix in-page tabs with navigation tabs.

### Cited findings
- NN/g: show "you are here" by changing the look of the navbar, icon or menu item, reinforced by breadcrumbs and headings. — [NN/g Navigation: you are here](https://www.nngroup.com/articles/navigation-you-are-here/)
- NN/g: breadcrumbs supplement a global navigation bar or left local navigation, and never replace them. — [NN/g Breadcrumbs](https://www.nngroup.com/articles/breadcrumbs/)
- NN/g: local navigation supports about 2-3 tiers before it intrudes on content. Use breadcrumbs for deeper levels. — [NN/g local navigation](https://www.nngroup.com/articles/local-navigation/)
- NN/g: mixing in-page tabs and navigation tabs in one tab control disorients users. — [NN/g tabs](https://www.nngroup.com/alertbox/tabs.html)
- Dynatrace design system: use breadcrumbs for deeply nested hierarchies to show the user's path. — [Dynatrace design: navigation](https://developer.dynatrace.com/design/navigation/)
- NN/g, modes: users must be able to see the current state. Applied by inference to scope pickers, because an environment or time scope is a mode. — [NN/g Modes](https://www.nngroup.com/articles/modes/)

### Inferences
- **System tabs:** a system entity page with tabs (Overview, Checks, SLOs, Incidents, Streams, Dependencies, Dashboards) fits NN/g's local navigation guidance if it stays at one tier of tabs plus a breadcrumb back to the catalog.
- **Scope pickers:** environment and time pickers are modes. Always show them, show their value in the URL, and keep them across navigation only when the meaning is unambiguous. This applies the modes guidance; no direct study was found.
- **Deep-link highlighting:** when a user lands on a deep link (for example, an incident opened from a notification), highlight the owning section in the global navigation and show breadcrumbs. Otherwise the user lacks orientation.

### Gaps
- No empirical study was found on scope pickers (environment, workspace or time) in monitoring tools.

## 8. Progressive disclosure of admin and settings; personal vs org settings

### Takeaway
Progressive disclosure has empirical support from Carroll's "training wheels" studies: novices who started with reduced feature sets did better. NN/g says progressive disclosure improves learnability, efficiency and error rate. The cost is that settings are harder to find at first, which Atlassian saw in its own testing.

### Cited findings
- Carroll's training-wheels studies:
  - Early use: the limited-feature design beat the full system on time, learning and satisfaction.
  - Later: participants who started with the core features performed better on advanced tasks, reported as a 52% speed gain.
  — [NN/g Training wheels UI](https://www.nngroup.com/articles/training-wheels-user-interface/)
- NN/g: progressive disclosure improves 3 of the 5 usability components: learnability, efficiency and error rate. It costs some complexity on the initial level. Staged disclosure is problematic when steps are interdependent. — [NN/g Progressive disclosure](https://nngroup.com/articles/progressive-disclosure/)
- Atlassian: relocated settings were initially harder to find, but felt logical once found because they matched other tools. Atlassian invested in onboarding users to settings. — [Atlassian](https://www.atlassian.com/blog/design/designing-atlassians-new-navigation)

### Inferences
- Moving admin out of the primary nav (behind a gear or settings entry, as GitHub, Slack and Linear do) is supported by progressive disclosure. The settings entry needs a consistent location and onboarding.
- Separating personal preferences (profile, notifications, theme) from org or instance settings is a common convention. Following convention is what made Atlassian's settings "feel logical".

### Gaps
- No published research was found on the GitHub, Slack or Linear settings IA (personal vs org split). Only the products' own structure exists as evidence, and it was not verified in this pass.

## 9. Card sorting and tree testing: validation methods and benchmarks

### Takeaway
Use tree testing to compare the four candidate IAs on identical tasks.
- **Benchmark:** median task success across 98 tree tests is about 62% (IQR 37-83%). Treat 80% or more as strong; scores rarely exceed that, because the test is text-only.
- **Card sorting:** use it earlier, to generate groupings. It needs more participants than usability tests, roughly 15 to 30.

### Cited findings
- Albert & Tullis, review of 98 tree-testing studies: median task success 62%, interquartile range 37-83%. Reported via NN/g. — [NN/g Interpreting tree test results](https://nngroup.com/articles/interpreting-tree-test-results/)
- Vendor heuristic scale:
  - under 50% is a serious problem
  - 50-65% needs work
  - 65-80% is acceptable
  - 80% or more is strong
  This is not peer-reviewed. — [Koji benchmarks](https://www.koji.so/visuals/tree-test-success-rate-benchmarks)
- Effective trees rarely score above 80%, because a tree test is top-down, text-only and has no other aids. — [Tree testing guidance (Treejack/Optimal docs mirror)](https://treetesting.atlassian.net/wiki/spaces/TTFW/pages/1310961)
- Directness is the share of participants who reach the right node without backtracking. Treejack's overall score weights success to directness 3:1. — [UXTweak help](https://www.uxtweak.com/help/?p=1578); [Treejack docs](https://treetesting.atlassian.net/wiki/x/8QAU)
- NN/g: card sorting needs more users than the 5 typical for usability tests. Secondary sources cite Tullis & Wood (2004) as finding 20-30 participants give results close to those of hundreds, and newer guidance suggests 10-15. Sources conflict. — [NN/g card sorting: how many users](https://www.nngroup.com/articles/card-sorting-how-many-users-to-test/); [UX Psychology summary](https://uxpsychology.substack.com/p/card-sorting-how-many-participants?open=false)
- NN/g recommends tree testing (reverse card sorting) to evaluate navigation categories. — [NN/g card sorting definition](https://www.nngroup.com/articles/card-sorting-definition/)

### Inferences
- Run a between-subjects tree test of A-D with the same 10-15 tasks drawn from real jobs. Example tasks:
  - "find why checkout-api is red"
  - "create an SLO"
  - "add a status page widget"
  - "rotate a secret"
  - "see all open incidents"
- Compare success and directness per task. Tasks that cross modes or objects will expose D and B weaknesses.
- Tree tests cannot evaluate icon-rail discoverability, inbox usefulness or the command palette. Follow up with first-click or prototype tests for those.

### Gaps
- No published directness benchmark was found.
- No authoritative tree-test participant count was found in this pass (NN/g's tree-testing article was not fetched).
