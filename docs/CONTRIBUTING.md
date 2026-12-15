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

## SDK versions

[versions.json](en-US/versions.json) sets the stable SDK major. Folders above it are previews; older ones are archived. The Git branch does not select the stable version.

- To publish a preview, add a `v<major>` folder under each section with pages ready to publish. List it in its parent's `meta.json`. Set `"root": "version"` in the folder's own `meta.json`. List an overview or quickstart first. If the preview contains only a migration guide, list the guide directly in `pages` (for example, `["./migration-v12"]`). Keep matching pages at the same relative path so readers can switch versions. Missing pages never inherit another version's content.
- Pin SDK links from versioned pages to the same major, including cards and related links (for example, `/docs/react/v11/reference/hooks/use-gt`). Shared pages link to SDK pages without a version so they follow stable. Link shared pages normally.
- Pin install commands to the documented package line. Before v12 the packages had different majors, so each v11 folder's `description` lists the applicable package versions.
- To promote a release, provide the new version for every previously published section, check shared links, examples and agent instructions, then change `stable` without moving files. Limit archived changes to important corrections.

## SDK references and examples

Put one self-closing block wherever a v12 reference needs a table or return type. Each block names its own public SDK import path and symbol, so a page can cover several APIs.

```mdx
<SDKParameters
  from='generaltranslation/runtime'
  symbol='GTRuntime.translateMany'
/>

<SDKReturns
  from='generaltranslation/runtime'
  symbol='GTRuntime.translateMany'
/>

<SDKProperties from='generaltranslation/api' symbol='ApiClientConfig' />
```

- Use `SDKParameters` for positional arguments, `SDKReturns` for a declared return type and `SDKProperties` for an object type or a component with declared props. For a constructor, use the class name. For instance methods, use `Class.method`. For a component, use its public name, for example `<SDKProperties from="gt-vue" symbol="Currency" />`.
- Keep a manual table for schema-only configuration, CLI flags, or a union or overload that needs separate call forms. Do not expose private types or change a public signature to fit a table.
- Document fields **in the SDK**. Use `@param name - Description.` for a function or method, and a documentation comment on each public property. For a callback type such as `type Loader = (locale: string) => Promise<Catalog>`, put the comment directly before the parameter inside the parentheses. Use `@defaultValue` on the parameter or property for an explicit default, referencing an exported constant when available. Optionality alone does not imply a default.
- Tables follow declaration order. Missing or conflicting descriptions fail validation. Review new fields and comments for public use before merging. Do not add row descriptions or overrides in MDX.
- Write examples, permissions, errors and behavioral details in MDX. A row links to a detail heading with the field's lowercase ID, such as `### Retry behavior [#retrypolicy]`. Omit the heading if the table already answers the question. See [the API client](en-US/platform/core/v12/reference/api-client.mdx).
- Run `pnpm generate:sdk-docs` and commit [sdk-facts.json](en-US/sdk-facts.json) if it changes. The site expands the blocks into ordinary Markdown before translation. `pnpm check:sdk-docs` checks for drift without writing.
- `pnpm check:sdk-examples` type-checks each `ts` or `typescript` block independently on pages with SDK blocks. Include imports and a filename. For an intentionally incomplete example, end the opening fence with `no-check` after the title. Guides without SDK blocks can opt in with `sdk: { checkExamples: true }` in frontmatter.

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
