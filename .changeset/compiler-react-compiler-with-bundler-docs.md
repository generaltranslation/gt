---
'@generaltranslation/compiler': patch
---

The README no longer says to keep the Babel plugin `lowerTaggedTemplates` out of a build that uses the bundler plugin. A build that runs React Compiler through Babel can list `lowerTaggedTemplates` before it, as long as the bundler plugin reads each file before Babel does, which it does in Vite wherever the two are listed, and React Compiler then compiles the components that hold a `msg` or `part` template or a `t` template the bundler plugin leaves. The README also says that oxc's port of React Compiler needs no rewriting.
