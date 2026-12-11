# Contributing to the General Translation docs

If you've found an error in our docs or have a suggestion, we're open to contributions. Please read through this guide before opening a pull request.

> When contributing to the docs, you must agree that you have authored 100% of the content, that you have the necessary rights to the content, and that the content you contribute may be provided under the [docs license](./LICENSE.md).

## How to contribute

1. **Fork** this repository
2. **Create a branch** off `samsara` for your changes (e.g. `fix/typo-in-quickstart`)
3. **Make your edits** following the conventions below and in [`DOCS-SKILL.md`](./DOCS-SKILL.md)
4. **Open a pull request** against `samsara` with a [Conventional Commits](https://www.conventionalcommits.org/) title (e.g. `docs: fix typo in the CLI quickstart`)

Until `samsara` ships, docs pull requests target `samsara` and need the `samsara` label; the **Prerelease label** check fails without it. If you can't add labels, ask a maintainer to add it. (See [Prerelease Branches](../CONTRIBUTING.md#prerelease-branches).)

A maintainer will review your PR. CI checks will run automatically to validate your changes. Merged changes under `en-US/` are published to [generaltranslation.com/docs](https://generaltranslation.com/docs) on the next site deploy, which the merge triggers.

## Development environment

`docs/` is the `gt-docs` package in this repository's pnpm workspace. Run `pnpm install` from the repository root, then run the validators from anywhere in the repository:

| Command                                      | What it checks                                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm --filter gt-docs test`                 | Unit tests for the validators                                                                                                                          |
| `pnpm --filter gt-docs validate`             | Every validator below                                                                                                                                  |
| `pnpm --filter gt-docs validate:links`       | Every internal link, anchor and sidebar link in the docs, and that each page parses                                                                    |
| `pnpm --filter gt-docs validate:unsafe-html` | `<script>`, `<iframe>`, `<object>`, `<embed>`, and `<style>` elements, `javascript:` URLs, and code in a page: `import`, `export`, and `{expressions}` |
| `pnpm --filter gt-docs validate:structure`   | Each `meta.json` lists the pages and folders beside it, and each page has frontmatter                                                                  |
| `pnpm --filter gt-docs typecheck`            | The validation scripts themselves                                                                                                                      |

CI runs `test` and `typecheck` in `.github/workflows/ci.yml` and `validate` in `.github/workflows/docs.yml`. The site that renders the docs lives in a separate repository, so there is no local preview here.

## Content structure

| Directory | What belongs here   |
| --------- | ------------------- |
| `en-US/`  | Documentation pages |

Commit English source content only. The site build generates translations and the API reference pages under `en-US/platform/openapi/reference/`.

## SDK editions

[editions.json](en-US/editions.json) names the package lines covered by each SDK edition. The edition is not necessarily the package major. Keep exactly one edition `stable`: unversioned SDK links from shared pages follow it. The Git branch does not select the stable edition.

- Put SDK pages under their section's edition folder. Pin links to other SDK pages to the same edition, including cards and related links (for example, `/docs/react/v11/reference/hooks/use-gt`). Link shared pages normally. Keep install commands on the documented package line.
- To publish a preview, register only sections with real pages, list the new folder in its parent's `meta.json` and give the folder `"root": "version"`. List an overview or quickstart first. Keep matching pages at the same relative file path so readers can switch editions. Missing pages do not inherit content from another edition.
- To promote a release, change the statuses to `stable` and `archived` without moving files. Review shared examples and agent instructions against the new stable packages. Limit archived changes to important corrections.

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

CI rejects `import` and `export` statements, `{expressions}`, the `<script>`, `<iframe>`, `<object>`, `<embed>`, and `<style>` elements, and `javascript:` URLs. It does not check `<form>` tags or `on*=` attributes, so avoid them yourself.
