# Releasing Zurp (automatic, from a git tag)

```
you: edit code → bump "version" in manifest.json → write CHANGELOG.md → git tag v3.1.1 → push
GitHub Actions (release.yml):
   ├─ build    check tag == manifest version → build Chrome + Firefox zips → Mozilla linter → GitHub Release
   ├─ firefox  web-ext sign --channel listed      → addons.mozilla.org review → users auto-update
   └─ chrome   chrome-webstore-upload-cli@4 (v2)  → Chrome Web Store review   → users auto-update
```
Every push to `main` also runs **ci.yml**: syntax check, build and linter. It publishes nothing.

## One-time setup

### 0. The first version in each store is uploaded by hand
Store APIs can only **update** an existing listing.
- **Firefox:** submit the first version on addons.mozilla.org yourself. It's simplest to submit 3.1.0 manually and skip 3.0.0.
- **Chrome:** create the item and upload the first zip in the Developer Dashboard.

### 1. Firefox API key (free)
1. https://addons.mozilla.org/developers/addon/api/key/ → **Generate new credentials**
2. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - `AMO_JWT_ISSUER`: the "JWT issuer" (it looks like `user:12345:678`)
   - `AMO_JWT_SECRET`: the "JWT secret"

### 2. Chrome Web Store API (optional; skip it and Chrome is skipped)
1. https://console.cloud.google.com → create a project, for example "zurp-release".
2. **APIs & Services → Library** → enable **Chrome Web Store API**.
3. **OAuth consent screen** → External. Fill in the app name and email, then click **Publish app** so the status is **In production**. In "Testing", refresh tokens expire after 7 days and releases would silently fail.
4. **Credentials → Create credentials → OAuth client ID → Desktop app**. Copy the Client ID and Client secret.
5. On your own computer, run `npx chrome-webstore-upload-keys` and follow the prompts. It prints a refresh token.
6. Add 5 repository secrets:
   - `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET`, `CWS_REFRESH_TOKEN`
   - `CWS_PUBLISHER_ID`: in the Developer Dashboard (Account / the URL), **not** the extension ID
   - `CWS_EXTENSION_ID`: the 32-letter ID of the Zurp item

**Never** put keys in code, `manifest.json` or an issue. Secrets are only visible to the workflow.

## Every release
```bash
# 1. change code, then:
#    manifest.json  → "version": "3.1.1"     (must be higher than the last store version)
#    CHANGELOG.md   → add a "## 3.1.1" section (becomes the release notes)
python3 scripts/build.py                     # optional local check
git add -A && git commit -m "Zurp 3.1.1"
git push
git tag v3.1.1 && git push origin v3.1.1     # ← this starts the release
```
Watch it under **Actions → Release**. A store whose secrets are missing is skipped with a notice.

You can also run it by hand: **Actions → Release → Run workflow**. Pick the stores, and tick "Chrome draft" to upload without submitting.

## If something fails
| Message | Fix |
|---|---|
| `Tag v3.1.1 does not match manifest version` | Bump `manifest.json`, commit, delete the tag and tag again |
| AMO: `Version 3.1.1 already exists` | Every upload needs a new version number |
| AMO: `401` / `Unauthorized` | Regenerate the API key and update both AMO secrets |
| Chrome: `invalid_grant` | The refresh token expired. Make sure the consent screen is In production, then create a new token |
| Chrome: item in review | Wait until the current review finishes; the store accepts one pending version |

Delete and re-create a tag: `git tag -d v3.1.1 && git push origin :refs/tags/v3.1.1`
