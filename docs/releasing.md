# Releasing

How to publish `@loom-forms/core`, `@loom-forms/react` and `@loom-forms/builder`. Nothing has been published yet, and no registry is configured: the owner chooses one before the first release.

The three packages share one version number and are always released together. `@loom-forms/react` and `@loom-forms/builder` depend on the exact version of the others (`workspace:*` becomes, for example, `0.2.0` in the published manifest), so mixing versions is never possible.

## Before the first release

1. **Choose the registry.** The public npm registry is pnpm's default. For another registry, pass `--registry <url>` to the commands below, or set it for the `@loom-forms` scope in your user `~/.npmrc`. Don't add an `.npmrc` with a registry or a token to this repository.
2. **Check the names are free.** Each of these should report "404 Not Found" or "No match found":

   ```bash
   pnpm view @loom-forms/core
   pnpm view @loom-forms/react
   pnpm view @loom-forms/builder
   ```

   On npm, a scope is a user or organisation name, so `@loom-forms` also has to be created (or owned) as an organisation at npmjs.com before anything can be published under it. If the scope or a name is taken, rename the packages: the names appear in the manifests, imports, documentation and `check:packages`, and a find-and-replace of `@loom-forms/` covers them.
3. **Public URL.** The repository's public home is `https://github.com/alex-bello/loom-forms`. Each manifest's `homepage`, `bugs` and `repository` (with its `directory`) point there, and the links in the package READMEs and changelogs are absolute URLs to it (`…/blob/main/docs/…`), because the registry's page can't follow a relative link out of the package. `check:packages` enforces both, with the rules in `scripts/packages/package-links.mjs`:
   - `homepage`, `bugs` (a string) and `repository` must have exactly the expected values, in any key order, and no other manifest field may hold a URL;
   - no file in the tarball (Markdown, `package.json`, `dist/` bundles, declarations and source maps, binary or not) may contain the name of a private git host at all, not even in a comment or an unused reference definition, in a file name, or as UTF-16 text (compressed content isn't unpacked). The match is a plain substring match in any letter case, meant for the long, dotted names of git hosts: a very short host name would match unrelated text;
   - a packaged Markdown file may link only to anchors, files in its own tarball (such as `LICENSE`), and `https:` or `mailto:` URLs. A URL on the host of one of this checkout's git remotes other than GitHub (such as a private mirror), or on a subdomain of it, fails, because readers can't open it; the hosts come from `git remote` at run time, after `insteadOf` rewrites and including push URLs, so no private host name is written into the repository. If git can't be read, `check:packages` warns and skips the private-host rules. The check renders each file with micromark and its GitHub-flavoured extension (the CommonMark and GFM rules GitHub and the registry follow), parses the HTML with parse5 (the HTML standard's parser, so entities, comments and attributes are read as a browser reads them), and checks the `href`, `src` and `srcset` of every element: links, images, autolinks, bare URLs and raw HTML tags, but not code or complete comments. A comment that never closes is read as HTML too. GFM renders a bare `www.` link as `http://`, so write `https://www.…`, and put example URLs in code spans. The output never names a private host: a link or field on one is shown as "a URL on a private git host", and any other mention in a message or a tool's output is replaced by "a private git host".

   The links follow `main`, not the released version: an older version's page on the registry links to the current docs. So don't rename or move a doc in `docs/`, or a heading that a package README links to, without updating those links; `check:packages` doesn't open the URLs, so it won't notice. If the repository moves, change `PUBLIC_REPOSITORY` in `package-links.mjs`, then replace `https://github.com/alex-bello/loom-forms` in `packages/*/README.md`, `packages/*/CHANGELOG.md` and `packages/*/package.json`: `check:packages` fails until all of them match.
4. **Author:** add an `author` field to the manifests only if you want one published.

## Each release

1. **Start from an up-to-date `main`** with a clean working tree.
2. **Choose the version.** Follow [Semantic Versioning](https://semver.org/). Before 1.0.0, a breaking change raises the minor version (0.1.x → 0.2.0).
3. **Bump all three manifests** to the same version:

   ```bash
   pnpm --filter "./packages/*" exec npm pkg set version=0.2.0
   ```

4. **Update the changelogs.** In each package's `CHANGELOG.md`, rename the "unreleased" heading to the version and date (`## 0.2.0 (2027-01-15)`), and add a new empty "unreleased" section for the next one. A package with no changes of its own says so ("No changes; released with the other packages.").
5. **Validate:**

   ```bash
   pnpm run validate
   ```

   This includes `check:packages`, which packs each package, checks its files and published manifest, runs `publint` and `attw` on the tarballs, and installs them in throwaway projects (Node without React, React 18 and React 19). It fails if the versions differ. The output must have no `warning:` line: one means a rule was skipped, such as the private-host rule when git can't list the remotes.
6. **Dry run:**

   ```bash
   pnpm -r publish --dry-run
   ```

   Each package is built (`prepack`) and packed in dependency order, and `[WARN] Skip publishing … (dry run)` is printed for each. pnpm refuses to publish from a branch other than `main` or with uncommitted changes; on a feature branch, `--no-git-checks` allows a dry run.
7. **Commit and tag** the release on `main`: a commit such as "Release 0.2.0" with the manifests and changelogs, and a tag `v0.2.0`.
8. **Push to the public repository:** before the first release, create `alex-bello/loom-forms` on GitHub as an empty public repository (no README, licence or `.gitignore`, so the first push is a fast-forward). Then check that the history you are about to make public names no private host, and push `main` and the tag there. A public commit can't be taken back, so never force-push to fix it: rewrite the commits before pushing them. `origin` is the private host, so name GitHub in the command (or add it once as a remote, for example `git remote add github https://github.com/alex-bello/loom-forms.git`; the checks never treat GitHub as private):

   ```bash
   node scripts/check-history.mjs main v0.2.0
   git push https://github.com/alex-bello/loom-forms.git main v0.2.0
   ```

   `check-history.mjs` reads the raw git objects the refs reach, merges included: every commit (its message, such as a `Reviewed-on:` trailer from a squash merge, its author and committer, and every other header), the annotated tag, every tree (so file and directory names) and every file's content, binary or not. It fails if any of them names the host of one of this checkout's other git remotes, or a subdomain of it, and it names the objects and commits, never the host. Run it as above, with the tag: `pnpm run check:history` checks only the local `main`. In a checkout with no private remote (a clone from GitHub, say) it passes, because there is no host to look for, so run it where the private remote is configured. It ignores replace refs (`git replace`), because a push sends the original objects, and it never prints the host. It needs git 2.31 or later.

   Check it is public: open one of the package README links, such as `https://github.com/alex-bello/loom-forms/blob/main/docs/i18n.md`, in a private browser window. If it doesn't open, every link and the `homepage`, `bugs` and `repository` of the published version lead nowhere, and a published version's metadata can't be changed.
9. **Publish:**

   ```bash
   pnpm -r publish --access public
   ```

   `--access public` is needed for the first publish of a scoped package to the public npm registry, which otherwise refuses it as a private package. With two-factor authentication, pnpm asks for a one-time code for each package. Add `--registry <url>` for another registry.
10. **Check the result:** `pnpm view @loom-forms/react` shows the new version, and installing it in an empty project works.

## If something goes wrong

- **The publish (step 9) fails after the tag is public (step 8):** first check what went out: `npm view @loom-forms/core@0.2.0 version` (and the same for `react` and `builder`; add `--registry <url>` for another registry) prints the version only if it was published. If it wasn't, it prints nothing, or, on the first release, when the package doesn't exist yet, an E404 error. If none went out and the fix needs no new commit (a login, two-factor code or a missing `@loom-forms` organisation), run step 9 again. If none went out and the fix needs a commit, make it on top of the release commit (which stays on the public `main`), delete the tag on GitHub and locally (`git push https://github.com/alex-bello/loom-forms.git :refs/tags/v0.2.0`, `git tag -d v0.2.0`, and `git push origin :refs/tags/v0.2.0` if you pushed it there too), tag the fixed commit again, and repeat steps 5 to 9 (skipping the creation of the GitHub repository in step 8), so the fix is validated and the history check covers it. If some packages went out, see the next point.
- **A publish fails part-way:** run the same `pnpm -r publish` again. pnpm skips versions that are already on the registry and publishes the rest.
- **A published version is broken:** publish a fixed patch version, and mark the broken one with `npm deprecate @loom-forms/react@0.2.0 "Use 0.2.1"`, which warns anyone who installs it. Unpublishing is restricted on npm (generally to the first 72 hours), and a version number can never be reused once published.

## What `check:packages` proves

| Check | What it rules out |
| --- | --- |
| File list | Source, tests or build files in the tarball; a missing README, licence, changelog, stylesheet or `dist` entry |
| Published manifest | The development-only `source` export condition, `src/` paths, `workspace:` ranges, a `homepage`, `bugs` or `repository` that isn't the public repository's, any other URL, mismatched versions |
| Markdown links | A link in a packaged Markdown file, as a browser reads its rendered HTML, to a file outside the package (`../../docs/…`), a URL (also an autolink, a bare URL or an HTML attribute) other than `https:` or `mailto:`, or a URL on a private git remote's host or a subdomain of it: none of them opens for a reader of the registry's page |
| Private host names | The name of a private git remote's host anywhere in a packaged file's text, binary files included |
| `publint --strict` | Export paths that point at missing files, and other manifest mistakes |
| `attw --profile esm-only` | Types that resolve under bundlers but not under Node's ESM rules (`moduleResolution: node16` or `nodenext`) |
| Consumer projects | A package that only works inside the workspace: they install the tarballs, type-check a usage file with `skipLibCheck` off, render `<Form>` and `<FormBuilder>` with React 18 and 19, and run core in Node with React absent |

The published declarations are post-processed by `scripts/packages/fix-declaration-imports.mjs`, which adds `.js` to their relative imports (`./schema` becomes `./schema.js`). The sources leave the extension out, which the `bundler` resolution used in this repository accepts but Node's ESM resolution doesn't.
