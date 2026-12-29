<div align="center">
  <a href="https://generaltranslation.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img alt="General Translation" src="https://generaltranslation.com/brand/gt-logo-light.svg" height="64">
    </picture>
  </a>
  <h1>gt-blood i18n library for Blood</h1>

  <p align="center">
    <a href="https://generaltranslation.com"><img alt="Made by General Translation" src="https://img.shields.io/badge/MADE%20BY%20General%20Translation-000000.svg?style=for-the-badge&labelColor=ffffff&color=000000"></a>
    <a href="package.blood"><img alt="gt-blood 0.0.0" src="https://img.shields.io/badge/gt--blood-0.0.0-CB3837.svg?style=for-the-badge&labelColor=000000"></a>
    <a href="https://github.com/anomalyco/blood/releases/tag/v0.0.25"><img alt="Blood 0.0.25" src="https://img.shields.io/badge/Blood-0.0.25-FAEBD7.svg?style=for-the-badge&labelColor=000000"></a>
    <a href="https://discord.gg/W99K6fchSu"><img alt="Join the community on Discord" src="https://img.shields.io/badge/Join%20the%20community-5865F2.svg?style=for-the-badge&logo=discord&labelColor=23272A&logoWidth=20"></a>
  </p>
</div>

## Getting started

**gt-blood** is a developer preview. Write English directly in a Blood app. General Translation extracts complete messages, translates them, and compiles the results into native Blood. The app can switch languages offline. Only the CLI needs GT credentials for cloud operations.

```blood
v.label(t"Save")
v.label(t"Hello, $name!")
v.label(t.plural(n, one: "One file", other: t.part"${t.COUNT} files"))
v.label(t"Total: ${t.currency(price, "USD")}")
```

[Run the inbox](#run-the-inbox) · [Install](#install-in-an-app) · [Messages](#write-messages) · [Rich text](#native-text-links-and-controls) · [Locales](#locale-selection) · [Packs](#split-catalogs-by-locale-and-feature) · [Design](#design-decisions) · [Testing](docs/testing.md)

## Run the inbox

The [example app](examples/inbox/main.blood) includes generated code and English and Spanish catalogs. On Apple Silicon with [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25), run the following commands. The first fetch downloads Blood's UI packages. You can skip the GT CLI and credentials for this demo.

```sh
git clone --depth 1 --branch codex/gt-blood https://github.com/generaltranslation/gt.git gt
cd gt/packages/blood
blood pkg fetch
blood check --frozen
blood test --release
blood run desk.main
```

Switch to **Español**, mark all messages as read, then reset the count. Click the guide link to toggle the translated hint. The [view and event handler](examples/inbox/main.blood) use ordinary Blood controls. The [tests](examples/inbox/inbox_tests.blood) exercise switching, plurals and link bindings.

## Install in an app

The native SDK and the [CLI](../javascript/cli) live in the same repository. Only the SDK ships in your app. The SDK needs permission to call the host ICU libraries. It links `libicucore` on macOS and `icui18n` and `icuuc` on Linux. Install the ICU development headers for Linux builds. CI builds the inbox and runs the SDK tests on Apple Silicon and x86-64 Ubuntu. It checks headless rendering on macOS. Windows, browsers and WebAssembly are outside v0.

### 1. Build the CLI

Use Node.js 24 and pnpm 10.20.0. Build the CLI outside your app. If you already cloned the [preview branch](https://github.com/generaltranslation/gt/tree/codex/gt-blood) for the inbox example, start at the repository root and skip the first two lines.

```sh
git clone --depth 1 --branch codex/gt-blood https://github.com/generaltranslation/gt.git gt
cd gt
pnpm --filter gt-libraries --filter 'gt...' install --frozen-lockfile
pnpm exec turbo run build --filter=gt
export GT_CLI="$PWD/packages/javascript/cli/dist/main.js"
export GT_REV="$(git rev-parse HEAD)"
node "$GT_CLI" --version
```

Below, `gt` stands for `node "$GT_CLI"`. The version number alone does not distinguish this branch from a published build. Use the same CLI revision for development and CI.

### 2. Add the native package

From the directory containing the app's `package.blood`, install the SDK as `gt` using the CLI commit from the previous step. The `--path` flag selects just the native package. Commit the manifest and `package.lock` so your team resolves the same revision.

```sh
blood pkg add "github:generaltranslation/gt@$GT_REV" --path packages/blood --name gt --allow-ffi
node "$GT_CLI" init --default-locale en --locales es
```

This creates a [GT configuration](examples/inbox/gt.config.json). Run the CLI inside one app package at a time. Use `src` to limit extraction to app files. By default the scanner skips generated files, manifests, dependencies, test files and build outputs.

### 3. Provide a locale once

Here is a complete small `main.blood` for a package called `demo`. Run **`gt blood` before `blood check`** so the generated `t` namespace exists. Reserve `t` and the filename `gt_generated.blood` for the CLI.

```blood
namespace demo

priv fn summary(name: str, count: i64) -> str needs { t.Intl } {
    t.plural(count,
        eq_0: "No new messages",
        one: t.part"One message for $name",
        other: t.part"${t.COUNT} messages for $name"
    )
}

pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    provide { t.Intl } {
        let text = summary("Ada", 3)
        std.sys.Stdio.write_out("$text\n")?
    }
}
```

```sh
node "$GT_CLI" blood
blood check --frozen
blood run demo.main
```

This prints `3 messages for Ada` before you supply any translations. In a UI app, provide `{ ui.WindowHost, t.Intl }` around `ui.run`. Functions that translate declare `needs { t.Intl }`. You never pass a locale to each message or create a translator in each file.

### 4. Translate and ship

| Command                                | Effect                                                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `gt validate`                          | Check source messages and report the position of invalid expressions.                                                            |
| `gt blood`                             | Compile the source and available local catalogs without a network request. Missing entries use the source wording.               |
| `gt blood --watch`                     | Recompile after saves. A failed source check leaves the last working catalog in place. Restart after changing the configuration. |
| `gt generate --source-only --metadata` | Inspect the extracted GT message trees and metadata locally.                                                                     |
| `gt translate`                         | Translate with GT Cloud, download the results and rebuild the generated module.                                                  |
| `gt download`                          | Fetch existing translations and rebuild the module.                                                                              |
| `gt blood --strict --check`            | Fail on missing or invalid translations and stale generated outputs without rewriting them.                                      |

Set `GT_PROJECT_ID` and `GT_API_KEY` in the **CLI environment** for cloud commands. Keep credentials out of the app. Commit the generated module and catalogs. Check the actual wording separately because structural validation cannot judge translation quality.

## Write messages

```blood
v.label(t"Save")
v.label(t"Hello, ${user.name}!")
v.label(t"Total: ${t.currency(total, "USD")}")
```

The `t` namespace is generated. Keep it free in views that use string tags. Ordinary holes accept strings, booleans, signed and unsigned integers through 64 bits, and floats. Use `$name` for a variable, `${user.name}` for an expression and `$$` for a literal dollar sign. In a string tag, `{name}`, `<guide>` and `#` are ordinary text. Blood checks the expression type. Use the helpers below when the locale affects the output.

### Which inputs must be literal?

GT needs to know the wording before the app runs. Put values that change at runtime in interpolation holes. For example, the sender and the count can change each time the view draws.

```blood
let summary = t.plural(n,
    one: "One unread message",
    other: t.part"${t.COUNT} unread messages from $sender"
)
```

| Input                                              | What GT accepts                                                                                                                              |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Branches of a plural, ordinal or fractional choice | A quoted string or a `t.part"…"` written directly in the branch                                                                              |
| `t.derive`                                         | Literal results from `if` or `match`. The condition or matched value can change at runtime.                                                  |
| Styles, currency codes and units inside tags       | A literal such as `"short"`, `"USD"` or `"kilometer"`                                                                                        |
| `@derive(gt.Messages)` field defaults              | An ICU string literal. Put variables such as `{name}` in the template.                                                                       |
| `@gt.Messages` options                             | Nonempty literal `id` and `context` strings, a positive safe integer for `max_chars`, and a boolean for `requires_review`. All are optional. |

For example, change `other: "$name has mail"` to `other: t.part"$name has mail"`. Blood would otherwise render the ordinary string before GT could identify the value. Call the generated helpers directly so GT can find each message and its branches.

Blood checks types and the GT CLI checks the source expressions. `blood check` alone accepts a runtime `str` wherever it accepts a string literal. Keep `gt blood --watch` running during development. It reports the file, line and column after each save and keeps the last successful catalog when a source check fails. In CI, run `gt blood --strict --check` and `blood check`.

### Counts and choices

When the choice is the whole message, pass the count first and label the branches.

```blood
let files = t.plural(n, one: "One file", other: t.part"${t.COUNT} files")
let rank = t.ordinal(place,
    one: t.part"${t.COUNT}st",
    two: t.part"${t.COUNT}nd",
    few: t.part"${t.COUNT}rd",
    other: t.part"${t.COUNT}th"
)
let weight = t.fractional(kg,
    one: t.part"${t.COUNT} kilogram",
    other: t.part"${t.COUNT} kilograms"
)
```

`t.plural` and `t.ordinal` take an `i64`. Use `t.fractional` for an `f64`. Always supply `other`. Optional categories are `zero`, `one`, `two`, `few` and `many`. Exact selectors like `eq_0`, `eq_42` and `eq_neg_1` take precedence. The CLI checks that exact keys are safe decimal integers.

Use plain strings for fixed wording. Use `t.part"…"` for variables, formatters or nested choices. An ordinary interpolated Blood string is already formatted by the time a function receives it. A part preserves the values so translators can move them. Use `t.part""` to show nothing for a category. Blood evaluates all supplied branches, so keep expressions cheap and free of side effects.

Inside a part, `${t.COUNT}` prints the innermost choice’s localized count. Blood checks that the count marker belongs to a branch. A literal `#` stays visible. For example, `t.part"Ticket #${t.COUNT}"` displays “Ticket #3” for a count of three in English.

When a choice is **inside a sentence**, interpolate the corresponding record (`t.Plural`, `t.Ordinal` or `t.Fractional`) with its `n` field. The surrounding text and the choice travel together as one message. A translator can move the entire choice or use different grammar in each branch.

```blood
let detail = t"$name packed ${t.Plural {
    n,
    one: "one box",
    other: t.part"${t.COUNT} boxes"
}} in $room"
```

Blood checks the numeric type, required fields, category names and values inside each part.

### Finite choices and select

Use Blood's exhaustive `match` when a choice selects a whole label or control. A new enum case makes an incomplete match fail at compile time. Use `t.derive` for a finite choice inside a sentence. The CLI extracts each complete sentence from literal `if` or `match` branches and groups the variants.

```blood
let label = match role {
    .Admin => t"Manage"
    .Member => t"Read"
}
let action = t"${t.derive(if archive { "Archive" } else { "Delete" })} project $name"
```

A message may expand to at most 1,000 possible texts. For a reusable ICU `select`, use a named template. Its selector is a `str`, so prefer an exhaustive Blood `match` when you want the compiler to catch a missing enum case.

### Formatting

| Helper inside a tag                 | Input                   | Options                                                                       |
| ----------------------------------- | ----------------------- | ----------------------------------------------------------------------------- |
| `t.num(price)`                      | `f64`                   | Optional second argument `"decimal"`, `"integer"`, `"percent"` or `"compact"` |
| `t.currency(price, "USD")`          | `f64`                   | Required three-letter uppercase currency code                                 |
| `t.unit(length, "kilometer")`       | `f64`                   | Required unit identifier                                                      |
| `t.date(ms, "short")`, `t.time(ms)` | `i64` Unix milliseconds | Optional `"short"`, `"medium"`, `"long"` or `"full"`. Defaults to `"medium"`. |

Styles, units and currency codes in tags must be literals. The source controls formatting, including when two sites share one translation but use different currencies. For a runtime time zone or currency, pass the result of `gt.datetime` or `gt.currency` as a string value, using `t.properties(t.locale()).canonical` for the current ICU locale. Use an ICU template for custom skeletons or offsets.

### Reusable templates

Use a named field when you want to share a template, attach translator context or bind a native control to a rich-text tag.

```blood
@derive(gt.Messages)
pub struct Inbox {
    @gt.Messages(context: "Greeting on the inbox screen")
    pub greeting: str = "Hello, {name}!"
    pub help: str = "Read the <guide>getting started guide</guide>."
}
```

Call `t.greeting(name: "Ada")` for a `str` or `t.help()` for `gt.Rich` within a locale scope. Use a non-generic struct with `str` fields. The CLI generates a function per field and uses ICU variable names as argument labels. Keep field names unique across the app and avoid the helper names above. The optional annotation accepts `id`, `context`, `max_chars` and `requires_review`. An `id` identifies the message to GT. The field name determines the Blood function name. Use `let original: Inbox = gt.Messages.originals()` to inspect the original templates without translating. Inside these ICU templates, `#` means the current plural count.

| ICU expression                                                   | Generated argument                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------- |
| `{name}`, `{role, select, admin {Admin} other {Member}}`         | `str`                                                   |
| `{n, plural, one {# seat} other {# seats}}`, `selectordinal`     | `i64` with exact branches, offsets and localized counts |
| `{price, number, ::currency/USD .00}`, `{rate, number, percent}` | `f64`                                                   |
| `{due, date, ::yMMMd}`, `{start, time, short}`                   | `i64` Unix milliseconds                                 |

A variable shared by a number and an integer plural takes `i64`. Using one name as both text and a number is an error.

### Direct formatting with ICU

The following functions return `str` and require `gt.Intl`, included in `t.Intl`. Pass a canonical locale such as `"en-US"` to format an individual value outside a translated sentence.

| Call                                         | Meaning                                                                                                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gt.system_locale()`                         | Read the system language tag. Returns `"und"` if unavailable.                                                                                       |
| `gt.integer(locale, n)`                      | Format an `i64` without converting the displayed value to a float.                                                                                  |
| `gt.number(locale, x, style, currency)`      | Format an `f64` with `"decimal"`, `"integer"`, `"percent"`, `"currency"` or an ICU skeleton starting with `::`. Supply `""` for an unused currency. |
| `gt.currency(locale, x, code)`               | Format an `f64` using an explicit currency code.                                                                                                    |
| `gt.datetime(locale, ms, kind, style, zone)` | Format `i64` Unix milliseconds as `"date"` or `"time"`. Use the styles above or a `::` skeleton. The empty zone uses the host time zone.            |
| `gt.relative(locale, x, unit)`               | Relative time for an `f64` in `year`, `quarter`, `month`, `week`, `day`, `hour`, `minute` or `second`. Negative values refer to the past.           |
| `gt.plural(locale, n, ordinal)`              | Get the category for an `i64`. Set the boolean to `true` for ordinals.                                                                              |
| `gt.plural_fractional(locale, x)`            | Get the cardinal category for an `f64` with display rounding.                                                                                       |

The category helpers return names such as `"one"` and `"other"`. If formatting fails, the wrappers fall back to the numeric value, timestamp, value and unit, or the category `"other"` as appropriate.

## Native text, links and controls

The SDK supplies ordered text runs, stable keys and typed actions. Blood owns widgets, layout, wrapping and input. The [inbox](examples/inbox/main.blood) renders a short sentence with a clickable `<guide>` using Blood's native controls.

```blood
let lang = t.locale()
let link = v.style(ui.Style { color: .Some(ui.Color.from_rgb(0x80caff, 1.0)) })
let help: gt.Interactive<Msg> = t.help_links(guide: .Help)
v.row("help", ui.Box { align: .Center }) { mut v =>
    help.each(mut v) { mut v, move run, move action =>
        if action is .Some(msg) {
            v.text(run.key, run.text, link)
            v.on_click(msg)
        } else {
            v.text(run.key, run.text, ui.StyleId.none())
        }
        v.describe_locale(lang)
    }
}
```

The generated `_links` method takes the template arguments and one action of the same cloneable `Msg` type per distinct tag. Binding names follow tag names. GT replaces punctuation with `_` and prefixes reserved or conflicting names with `link_`. `each` supplies the innermost bound action as an `Option<Msg>`. It follows translated order even when the translator moves a link. Repeated tags get distinct keys.

For styling alone, pass a rich message to `gt.T`. It visits the runs in order and hands ownership of each `gt.Run` to your callback. The example row suits short controls. Use a native text control with the wrapping behavior you need for longer content.

```blood
gt.T(mut v, t.help()) { mut v, move run =>
    let style = if run.has("guide") { link } else { ui.StyleId.none() }
    v.text(run.key, run.text, style)
}
```

- `gt.Rich.runs` exposes the segments. Each has `text`, `tags` ordered outermost first, and a `key`. Use `.plain()` for a single string or consume the message with `.into_runs()` to assign any missing keys. The tag path and occurrence distinguish controls within a message.
- `gt.interactive(move message, [gt.Action { tag: "guide", msg: .Help }])` lets an app bind only some tags. Prefer the generated method for compile-time checks on all bindings.
- For manual construction, start with `gt.rich()`, call `.open(tag)`, `.push(text)` and `.close(tag)`, then check `.balanced()`. `gt.from_runs(move runs)` accepts already keyed segments. User values stay text, including strings that look like markup.

## Locale selection

Use `provide { t.Intl }` at the entry to each independent window or test. In a multilingual app, the first lookup resolves the system locale. A single-locale embedded build skips this step and always returns the configured default. Call `t.set_locale("es")` before the first lookup to use a saved preference. Every subsequent lookup in that scope uses the selected locale until it changes. Persist the preference yourself if it should survive an app restart. A nested `provide { t.Intl }` starts a fresh scope. Returning restores the previous one.

```blood
let current = t.locale()
let next = t.next_locale(current)
let label = t.properties(next).native_name
```

Call `t.set_locale(next)` in your event handler. Use `t.locales()` for the complete list and `t.is_rtl()` for layout. `t.resolve(code)` handles case, underscores and regional fallback to the longest configured prefix. Unknown locales use `t.default_locale()`. A GT `customMapping` can associate a catalog key with a canonical locale for formatting.

`t.properties(code)` returns a `gt.Locale` with `code`, `canonical`, `name`, `native_name`, `language`, `region_code`, `script`, `emoji` and `rtl`. `gt.fold_locale(tag)` only lowercases ASCII and replaces underscores with hyphens. Use `t.resolve(code)` when you want a supported locale.

For text that will be displayed later, keep the underlying app data and render a tagged string in the active view. That keeps pending messages in sync with language changes.

## Split catalogs by locale and feature

The default `"embedded"` mode compiles all selected translations into the app. For a large app add a `blood` section to [gt.config.json](examples/inbox/gt.config.json). The optional `locales` selects a subset of configured targets for either mode. An empty list builds only the source language.

```json
{
  "blood": {
    "mode": "packs",
    "locales": ["es"],
    "directory": "translations/packs",
    "chunks": { "inbox": ["main.blood"], "settings": ["settings/**/*.blood"] }
  }
}
```

`directory` and `chunks` apply only to `"packs"`. Their defaults are `translations/packs` and a single shared group. The name `common` is reserved. Run `gt blood` and ship the desired `.gtpack` files with the generated module. English and formatting logic stay compiled. Translated text lives in per-locale resources. Shared, unmatched and ambiguous messages go into `common`. A feature with no translated entries has no resource. The CLI leaves old pack files on disk. Package only files from the current build.

```blood
fn load_feature(mut catalog: t.Catalog, feature: str) -> bool needs { std.sys.Fs } fails { std.sys.IoError } {
    let path = catalog.pack_path(feature)
    if path.is_empty() { return false }
    let bytes = std.sys.Fs.read(path)?
    catalog.load(feature, bytes)
}
```

Load `common` when present at startup and then the active feature. Resolve paths relative to your app’s resource root. You can supply bytes from any storage. The SDK checks the version, locale, feature, offsets and UTF-8 before swapping in a pack. A failed load preserves the previous content. Until loaded, the app displays the source language. Create the catalog with `let catalog = t.catalog(t.locale())` and load the required packs once per locale. `catalog.pack_path("inbox")` returns `""` if there is no file for this locale. `catalog.has_pack("inbox")` tells you whether the load succeeded. Keep the catalog in app state and lend it to the view without copying the resources.

```blood
provide { t.Packs(catalog) } {
    v.label(t"Hello, $name!")
}
```

This optional layer is available in pack mode inside an existing `t.Intl` scope. It uses its catalog only while the selected locale matches. When the language changes, load a catalog for the new locale. A mismatched catalog delegates to the enclosing scope. If two nested catalogs match the current locale, the inner one takes precedence, including its source fallback for unloaded features.

The generated catalog uses `gt.packs()` for storage. Its low-level methods `.has(feature)`, `.load(feature, bytes, version)`, `.view_text(feature, leaf)` and `.text(feature, leaf)` use numeric indices. The view borrows UTF-8 from the pack and the text method returns an owned string. Use `t.Catalog` in app code so the indices and expected file digests stay in sync.

## Design decisions

**Install the native SDK with Git.** Blood pins the `gt` package in `packages/blood` to a Git revision. Keeping the SDK and generator together lets an app pin both to the same commit. It depends on the host ICU libraries for international formatting. The example owns the UI dependency. Extraction, validation, translation and code generation stay in the [GT CLI](../javascript/cli/src/blood) so Blood uses the same message trees and cloud pipeline as other GT clients.

**Keep the sentence together.** The usual API is a tagged Blood string. You can add a variable without naming a new function or maintaining a translation key. The CLI assigns positional placeholders such as `v0` so renaming a local variable preserves the message. Translators can reorder values and choose different plural categories. A named ICU template is useful when a message needs context, reuse or typed actions.

**Check each thing where it is visible.** Blood checks the values, numeric kinds, required fields and action types against the generated module. The CLI sees the source literals, checks their grammar and validates translated trees. Passing a runtime string in place of a required literal can pass the Blood type checker alone. Always run both checks. Generated builders and argument records support Blood's tag and call syntax. Write the message using the syntax above and regenerate the file after changes.

**Scope language to the app.** A Blood provider lets windows and tests use different locales without global mutable state or an extra argument at each call. The app decides when to persist a choice, load resources and redraw. Translations describe text and tag placement. Only the app can supply event handlers and widgets.

**Compile the common path.** The CLI emits direct matches for static labels and a prefix tree for the literal pieces and typed holes of interpolated messages. Runtime values stay out of lookup keys. The application does no message parsing or disk I/O during lookup. ICU caches up to 16 formatter configurations per thread and releases resources on eviction and thread exit.

**Choose a size and latency tradeoff.** Embedded text minimizes lookup cost. Packs move translated text out of the executable while keeping source fallbacks and rendering code native. Loading a pack verifies and indexes the entire feature once. Splitting by feature helps most when an app ships or loads only part of a catalog.

## Verification

See [Contributing](CONTRIBUTING.md) for workspace setup, linting, Git hooks and CI.

At the SDK root, run `blood check --frozen`, `blood lint` and `blood test --release`. Inside the app package, run `gt blood --strict --check` as well. See [testing and benchmarks](docs/testing.md) for offline tests, the local GT Cloud round trip, headless rendering, and measurements for both catalog modes.
