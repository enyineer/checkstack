# @checkstack/eslint-plugin

## 1.0.0

### Major Changes

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

### Minor Changes

- fe5dedc: New published package `@checkstack/eslint-plugin` with the `checkstack/porcelain-visual-rules` rule, so third-party plugins can run the same Porcelain style check as the Checkstack frontends. The rule flags, in `className` strings, template literals, class-helper arguments (`cn`, `clsx`, `cva`, `twMerge`, ...) and class/style constants: gradients, resting shadows (only `shadow-float` is allowed for floating layers), blur filters, glow and aurora effects, raw Tailwind palette colours and hard-coded hex / rgb colours, `rounded-full` outside avatars, left-border status stripes, and infinite animations that are not behind the `isLowPower` / `reduceMotion` guard. Every message names the design token to use instead. Use it with `checkstack.configs.recommended` in a flat ESLint config.
- fe5dedc: `checkstack/porcelain-visual-rules` now also flags: any string whose tokens look like Tailwind classes (not only variables named like class containers), large radii (`rounded-xl` and up), tinted primary fills (`bg-primary/10`; the solid ink `bg-primary` and `hover:bg-primary/90` stay allowed), uppercase or tracked-out eyebrows (`uppercase font-mono` code tokens without wide tracking stay allowed), emoji in JSX text and string literals, and hard-coded hex / rgb colours in plain strings. New option `allowHardcodedColors` for token-definition files. Not breaking relative to 0.x (the package is new in 1.0): plugins that run the rule with the recommended config may see new errors for these patterns.

### Patch Changes

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: The Porcelain visual rules scan class names and inline styles in linear time. Two patterns could backtrack polynomially on crafted input (repeated `:data-[` variants, repeated colour property names); they now split the input and test each part with an anchored pattern, with the same results.
- fe5dedc: Remove the deprecated `pillToneStyles` table and the `useAnimatedNumber` hook.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `pillToneStyles` or `useAnimatedNumber`. For status colours, map a `StatusPillTone` to its Porcelain status kind with `pillToneKind` and read `statusKindStyles[kind].text` / `.fill`, or render `StatusPill` / `StatusBadge`. `StatusPillTone` and `pillToneKind` stay. `neutralToneStyle` is also removed (see the sentence-case sweep changeset).

  Every core consumer now reads the Porcelain status tokens. Accent stripes that had already been flattened to a neutral rule are dropped where they carried nothing (public status page event cards, the automation run header). The status page's `severityStripeClass` helper is removed.
