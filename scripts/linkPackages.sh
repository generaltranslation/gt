# Link core
cd packages/javascript/core
pnpm link
cd ../../..

# Link cli
cd packages/javascript/cli
pnpm link
pnpm link generaltranslation
cd ../../..

# Link supported-locales
cd packages/javascript/supported-locales
pnpm link
pnpm link generaltranslation
cd ../../..

# Link react
cd packages/javascript/react
pnpm link
pnpm link generaltranslation
pnpm link @generaltranslation/supported-locales
cd ../../..

# Link next
cd packages/javascript/next
pnpm link
pnpm link generaltranslation
pnpm link @generaltranslation/supported-locales
pnpm link gt-react
cd ../../..

# Link sanity
cd packages/javascript/sanity
pnpm link
pnpm link generaltranslation
cd ../../..
