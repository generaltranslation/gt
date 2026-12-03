---
'@generaltranslation/compiler': minor
---

The bundler plugin has a `lowerTaggedTemplates` option for a build that runs React Compiler's Babel plugin (`babel-plugin-react-compiler`), which skips a component or hook that holds a tagged template with values. The plugin already replaces most `t` templates with a call, but a `msg` or `part` template, and a `t` template it cannot read as written, stayed templates, and nothing rewrote them in a bundler build. With `gtCompiler({ lowerTaggedTemplates: true })` each of them becomes a call that passes the same strings, as the Babel plugin `lowerTaggedTemplates` writes in a Metro build. The option is off by default, and a build that does not set it is unchanged. A build that runs oxc's port of React Compiler does not need it: that port compiles such a component as it is written.
