# Vendored fonts

These files are the `latin` subset of the two variable families the root layout
uses. They are committed so `next build` performs no network fetch; see
`tests/unit/font-build-determinism.test.ts`.

| File | Family | Source | Version |
| --- | --- | --- | --- |
| `inter-latin-variable.woff2` | Inter | `https://fonts.gstatic.com/s/inter/v21/UcC73FwrK3iLTeHuS_nVMrMxCp50SjIa1ZL7.woff2` | v21 |
| `newsreader-latin-variable.woff2` | Newsreader | `https://fonts.gstatic.com/s/newsreader/v26/cY9AfjOCX1hbuyalUrK4397yjA.woff2` | v26 |

Both families are licensed under the SIL Open Font License 1.1
(`https://openfontlicense.org`). The `opsz` axis of Newsreader is left at the
browser default, which is what the previous `next/font/google` declaration
produced for weights 400, 500 and 600.
