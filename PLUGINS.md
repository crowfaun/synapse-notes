# Synapse plugins

Synapse has a small plugin system. Plugins can add **tile types**, **right-sidebar panels**, **fenced code-block renderers** (e.g. ```` ```mermaid ````) and **top-bar buttons**, and can read the vault and call your configured AI provider.

Built-in plugins live in `src/plugins/builtin/` and are switched on/off in **Settings → Plugins**. Community plugins are single JavaScript files installed from the same page.

## Built-in plugins

| Plugin | What it does |
| --- | --- |
| **Mermaid AI** | Renders ```` ```mermaid ```` blocks in notes as diagrams. Adds a **Mermaid diagram** tile with a source editor, live preview and an AI prompt box that writes Mermaid from plain English (using the provider set in Settings → AI). |
| **Google Calendar** | Adds a **Calendar** right-sidebar tab and tile showing upcoming events. Read-only OAuth via Google Identity Services. Add a Google OAuth *Web* client ID in the plugin's settings and authorise your app origin (e.g. `http://localhost:5173`). |

## Writing a community plugin

A plugin is one JavaScript file that exports an object with an `id`, `name` and `activate(ctx)`:

```js
module.exports = {
  id: 'my-plugin',
  name: 'My Plugin',
  version: '1.0.0',
  description: 'What it does',
  settings: [
    { key: 'greeting', label: 'Greeting', type: 'text', default: 'Hello!' },
  ],
  activate(ctx) {
    ctx.registerTopBarAction({
      id: 'hello',
      label: 'Hello',
      onClick: () => ctx.toast(ctx.getConfig('greeting', 'Hello!')),
    });
  },
};
```

Install it from **Settings → Plugins → Community plugins** by pasting the code, choosing a `.js` file, or entering a URL. Then flip its switch on. Installed plugins are saved in your workspace settings (and therefore in the vault's `.synapse/workspace.json`).

### The `ctx` object

| Method | Purpose |
| --- | --- |
| `ctx.registerTileType({ type, label, hint, icon, dot, defaultSize, create, render })` | Add a tile type to the **Add tile** menu. `render(props)` returns React nodes; `props` has `page`, `tile`, `update(patch)`, `editing`, `stopEdit()`, `openPageByTitle()`, `toast()`. |
| `ctx.registerPanel({ id, label, icon, render })` | Add a right-sidebar tab. `render(props)` gets `page`, `openPage`, `openPageByTitle`, `toast`. |
| `ctx.registerCodeBlock({ language, render })` | Render fenced code blocks with that language. `render({ code, pageId, tileId })`. |
| `ctx.registerTopBarAction({ id, label, icon, title, onClick })` | Add a button to the top bar. |
| `ctx.getWorkspace()` | Read the current workspace (pages, settings, …). |
| `ctx.getConfig(key, fallback)` / `ctx.setConfig(key, value)` | Read/write this plugin's saved settings. |
| `ctx.getAiSettings()` | The AI provider settings from Settings → AI. |
| `ctx.toast(message, actionLabel?, onAction?)` | Show a toast. |
| `ctx.onDispose(fn)` | Run cleanup when the plugin is disabled. |

`activate` may also return a cleanup function.

### Adding a built-in plugin

1. Create `src/plugins/builtin/myPlugin.tsx` exporting a `PluginDefinition` (set `source: 'builtin'`).
2. Add it to `BUILTIN_PLUGINS` in `src/plugins/builtin/index.ts`.
3. Optionally declare `settings` — the Plugins settings page renders the controls automatically.

The registry (`src/plugins/registry.ts`) activates enabled plugins, tracks what each one contributed, and removes exactly those contributions when it is disabled. React components read the live contributions with `usePlugins()`.
