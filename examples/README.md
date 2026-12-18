<p align="center">
  <a href="https://generaltranslation.com" target="_blank">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img src="https://generaltranslation.com/brand/gt-logo-light.svg" alt="General Translation" width="100" height="100">
    </picture>
  </a>
</p>

# Examples

These apps demonstrate how to integrate `gt-next` and `gt-react`. Each example includes setup instructions.

Try the [Next.js translation splitting example](./next-translation-chunks) to see which translations load with a route and which load when you open a lazy component.

# Example README Template

Use this template for each example app's README:

```markdown
<p align="center">
  <a href="https://generaltranslation.com" target="_blank">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://generaltranslation.com/brand/gt-logo-dark.svg">
      <img src="https://generaltranslation.com/brand/gt-logo-light.svg" alt="General Translation" width="100" height="100">
    </picture>
  </a>
</p>

# [LIBRARY] + [FRAMEWORK] Example

[One sentence description of what this example demonstrates.]

[Live demo link if available]

## Quick Start

### Clone and install

\`\`\`bash
git clone https://github.com/generaltranslation/gt.git
cd gt-libraries/examples/[EXAMPLE_NAME]
npm install
\`\`\`

### Run development server

\`\`\`bash
npm run dev
\`\`\`

### Build for production

\`\`\`bash
npm run build
npm start
\`\`\`

## Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/generaltranslation/gt/tree/main/examples/[EXAMPLE_NAME])

## Documentation

- [[LIBRARY] docs](https://generaltranslation.com/docs/[LIBRARY_PATH])
```

### Template Variables

| Variable         | Description     | Example                              |
| ---------------- | --------------- | ------------------------------------ |
| `[LIBRARY]`      | GT library used | `gt-next`, `gt-react`                |
| `[FRAMEWORK]`    | Framework/tool  | `Next.js`, `Vite`, `Expo`            |
| `[EXAMPLE_NAME]` | Directory name  | `next-create-app`, `vite-create-app` |
| `[LIBRARY_PATH]` | Docs path       | `next`, `react`                      |
