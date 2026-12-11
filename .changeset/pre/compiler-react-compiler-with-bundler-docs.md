---
'@generaltranslation/compiler': patch
---

The README no longer says to keep the Babel plugin `lowerTaggedTemplates` out of a build that uses the bundler plugin. A build that runs React Compiler through Babel can list `lowerTaggedTemplates` before it, as long as the bundler plugin reads each file before Babel does. In Vite and Rollup it does wherever the two are listed, unless the Babel plugin's `transform` hook also sets `order: 'pre'`, in which case the bundler plugin has to be listed first. In Vite a Babel plugin with an ordinary `transform` hook also needs `enforce: 'pre'`, so that it gets each file before Vite compiles its JSX. React Compiler then compiles the components that hold a `msg` or `part` template or a `t` template the bundler plugin leaves. The README also says that oxc's port of React Compiler needs no rewriting.
