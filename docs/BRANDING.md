# The client's logo

The top bar starts with the client's logo, in place of "Smart Router". The name
and the files belong to the deployment's configuration, never to this
repository or the image.

| What | Where the web reads it |
|---|---|
| The client's name, as they write it | `CUSTOMER_NAME` on the web container |
| `logo-light`: wide, dark ink, for the light theme | `BRANDING_DIR` (`/app/branding`) |
| `logo-dark`: wide, light ink, for the dark theme | the same folder |
| `icon`: square, readable on both themes, for a narrow bar | the same folder |

- **Files:** `.svg` or `.png` (the SVG wins when both exist), 256 KB each at
  most. A larger or empty file is treated as missing. Transparent background,
  no empty margin. A PNG logo at least 88 px high; an icon at least 88 × 88.
- **Size on screen:** 22 px high, at most 140 px wide. A wider shape is scaled
  down to fit, so about 6:1 is the widest that keeps its full height.

## What shows when

| The deployment has | Wide bar | Narrow bar (860 px or less) |
|---|---|---|
| A logo for the theme in use | The logo | The icon |
| No logo for that theme, a name | The name | The icon |
| No logo and no name | "Smart Router" | The icon |
| No icon, a name | As above | The name |
| No icon and no name | As above | Nothing, as before |

The sign-in page and the standalone page do not show it.

## How it is served

`GET /api/branding/{logo-light,logo-dark,icon}` on the web serves those three
files and no other, with a policy that lets an SVG run no script. With
`AUTH_MODE=enabled` it is behind the sign-in like every page. The address
carries a version of the file, so a changed file shows on the next page load
without a restart. Each logo is a plain file in one folder: on Kubernetes a
ConfigMap mounted there (as a directory, not by `subPath`, which never
updates); under compose a read-only bind mount.

Tests: `apps/web/src/lib/__tests__/branding.test.ts`.
