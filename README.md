<!--
@file README.md
@author pi
@brief Publishable Pi package for prompt translation.
@date 2026-05-28
-->

# pi-prompt-translate

A publishable Pi package containing the `prompt-translate` extension.

It translates Chinese prompts into English before sending them to the model, provides an `Alt+T` shortcut for manual editor translation, and an `Alt+Shift+T` shortcut to toggle auto-translation on or off.

## What this package is

This repository is intended to be installed as a Pi package from **git** or **npm**.

Unlike `pi install /absolute/path/to/package`, git/npm installs do **not** depend on your source folder continuing to exist at the same absolute path.

## Install

### Option A: install from git

```bash
pi install git:github.com/jaychen996/pi-prompt-translate
```

Pin to a tag if desired:

```bash
pi install git:github.com/jaychen996/pi-prompt-translate@v0.1.1
```

### Option B: install from npm

```bash
pi install npm:pi-prompt-translate
```

Or with a scoped package name if you later publish under one:

```bash
pi install npm:@jaychen996/pi-prompt-translate
```

## Configuration

Add this to `~/.pi/agent/settings.json`:

```json
{
  "promptTranslate": {
    "provider": "DeepSeek",
    "model": "deepseek-v4-flash",
    "autoTranslate": true,
    "targetLanguage": "English",
    "previewBeforeSend": true
  }
}
```

If `provider` and `model` are omitted, the extension uses the current Pi session model for translation.

## Usage

- Auto mode: when `autoTranslate` is `true`, Chinese input is translated before sending.
- Preview mode: when `previewBeforeSend` is `true`, the translated text is placed back into the editor; press Enter again to send it.
- Manual mode: press `Alt+T` to translate the current editor text.
- Quick toggle: press `Alt+Shift+T` to enable or disable automatic translation.
- Commands: run `/prompt-toggle`, `/prompt-on`, `/prompt-off`, or `/prompt-status` inside Pi.

## Behavior notes

- Automatic triggering currently checks for **Chinese** characters only.
- `Alt+Shift+T` persists the `autoTranslate` setting by updating `~/.pi/agent/settings.json`.
- Long source text is normalized and truncated to the extension's internal limit before translation.
- The translation cache is stored locally at `~/.pi/agent/prompt-translate-cache.json`.

## Publish this package

### Publish to git

```bash
git init
git add .
git commit -m "init pi-prompt-translate"
git branch -M main
git remote add origin git@github.com:jaychen996/pi-prompt-translate.git
git push -u origin main
```

Optional tag:

```bash
git tag v0.1.1
git push origin v0.1.1
```

### Publish to npm

If the package name is available:

```bash
npm login
npm publish --access public
```

If you use a scope such as `@jaychen996/pi-prompt-translate`, update `package.json` first and then publish:

```bash
npm login
npm publish --access public
```

## Update after publishing

### For git installs

- If users installed an unpinned branch/ref, they can run:

```bash
pi update --extensions
```

- If users installed a pinned tag, publish a new tag and reinstall with the new ref.

### For npm installs

1. Bump `version` in `package.json`
2. Publish again
3. Users run:

```bash
pi update --extensions
```

## Local development

You can still test locally during development:

```bash
pi install ./pi-prompt-translate
```

But note that local path installs are referenced in place. Moving or deleting that source folder will break the install.

## Files

```text
pi-prompt-translate/
├── .gitignore
├── package.json
├── README.md
└── extensions/
    └── prompt-translate.ts
```
