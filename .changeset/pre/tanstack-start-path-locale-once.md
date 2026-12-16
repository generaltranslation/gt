---
'gt-tanstack-start': patch
---

With `localeRouting`, a supported locale in the URL is used as is: choosing the locale from the path no longer reads the locale cookie and the `Accept-Language` header or browser languages to match it again. The server still writes the locale cookie. Links generated on the server use the request's locale without matching it again for every link.
