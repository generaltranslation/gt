# Contributing to the General Translation docs

If you've found an error in our docs or have a suggestion, we're open to contributions. Please read through this guide before opening a pull request.

> When contributing to the docs, you must agree that you have authored 100% of the content, that you have the necessary rights to the content, and that the content you contribute may be provided under the [docs license](./LICENSE.md).

## How to contribute

1. **Fork** this repository
2. **Create a branch** off `samsara` for your changes (e.g. `fix/typo-in-quickstart`)
3. **Make your edits** following the conventions below and in [`DOCS-SKILL.md`](./DOCS-SKILL.md)
4. **Open a pull request** against `samsara` with a [Conventional Commits](https://www.conventionalcommits.org/) title (e.g. `docs: fix typo in the CLI quickstart`)

Until `samsara` ships, docs pull requests target `samsara` and need the `samsara` label; the **Prerelease label** check fails without it. If you can't add labels, ask a maintainer to add it. (See [Prerelease Branches](../CONTRIBUTING.md#prerelease-branches).)

A maintainer will review your PR. CI checks will run automatically to validate your changes.

## Development environment

`docs/` is the `gt-docs` package in this repository's pnpm workspace. Run `pnpm install` from the repository root, then run the validators from anywhere in the repository:

| Command                                          | What it checks                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `pnpm --filter gt-docs test`                     | Unit tests for every validator (links, unsafe HTML, callouts, reference links, docs structure) |
| `pnpm --filter gt-docs validate`                 | Every validator below                                                                          |
| `pnpm --filter gt-docs validate:links`           | Every internal link and anchor in the docs                                                     |
| `pnpm --filter gt-docs validate:unsafe-html`     | `<script>`, `<iframe>`, `<object>`, `<embed>`, and `<style>` elements                          |
| `pnpm --filter gt-docs validate:javascript-urls` | `javascript:` URLs                                                                             |
| `pnpm --filter gt-docs validate:callouts`        | Callout types                                                                                  |
| `pnpm --filter gt-docs validate:reference-links` | Inline-code API symbols resolve to reference pages                                             |
| `pnpm --filter gt-docs validate:structure`       | `meta.json` filetree, section structure, and page frontmatter                                  |
| `pnpm --filter gt-docs typecheck`                | The validation scripts themselves                                                              |

CI runs `test` and `typecheck` in `.github/workflows/ci.yml` and `validate` in `.github/workflows/docs.yml`. The site that renders the docs lives in a separate repository, so there is no local preview here.

## Content structure

| Directory | What belongs here   |
| --------- | ------------------- |
| `en-US/`  | Documentation pages |

Commit English source content only. The site build generates translations and the API reference pages under `en-US/platform/openapi/reference/`.

## MDX formatting conventions

- All content files use `.mdx` (Markdown with JSX support).
- Use standard Markdown syntax: headings, lists, code blocks, links, images, tables.
- Use fenced code blocks with a language identifier (e.g. ` ```tsx `).
- Keep lines reasonably short for readable diffs.

## Frontmatter requirements

Every MDX file must include a YAML frontmatter block at the top.

```yaml
---
title: Page Title
description: A brief description of the page
---
```

The frontmatter must be valid YAML with a non-empty `title`; `description`, when present, must be a string. CI rejects pages that break this.

## What's not allowed

MDX files are executed during the site build, so never use these in docs pages:

- `import` or `export` statements in MDX files
- `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, or `<style>` tags
- `on*=` event handler attributes (e.g. `onclick`, `onerror`)
- `javascript:` URLs

CI rejects the `<script>`, `<iframe>`, `<object>`, `<embed>`, and `<style>` elements and `javascript:` URLs. It does not check `import`/`export` statements, `<form>` tags, or `on*=` attributes, so avoid them yourself.

## Carrying over fixes from content

Until `samsara` ships, fixes to the current (v11) docs still land in [generaltranslation/content](https://github.com/generaltranslation/content). Carry them over on a branch off `samsara`, from the root of this repository:

```sh
git -C <content clone> fetch origin
git -C <content clone> diff <last carried SHA>..origin/main -- docs/en-US ':(exclude)docs/en-US/platform/openapi/reference' ':(exclude)docs/en-US/platform/openapi/openapi*.json' | git apply -3
```

The last carried SHA is the one in the newest commit subject containing `content@` (`git log --format=%s -- docs/en-US | grep -m1 'content@'`, which matches subjects only); the import commit is the first. Resolve any conflicts, then commit as `docs: carry over content@<short sha>`, using the short SHA of the content `origin/main` you diffed to.
