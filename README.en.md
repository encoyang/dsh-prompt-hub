# DSH Prompt Hub

[中文](./README.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin that adds a sidebar **Template library**. Package and folder name: `dsh-prompt-hub`. Targets DSH `0.2.3-alpha.2`. MIT licensed.

## Usage

- The library supports categories, favorites, title/description search, sort by update time, plus edit, copy, and delete.
- New templates include a title (50 characters), description (120 characters), category, and body. Use `{{variable}}` in the body; duplicate names share one field, ordered by first appearance.
- The editor can turn a body selection into a variable and set required/optional, single-line/multi-line, and defaults. Variable settings are kept by name when the body changes. You can try a draft before saving.
- When applying a template, fill variables; the right-hand **Prompt** pane stays in sync (filled values highlighted, empty ones dashed) and is editable in place. Apply and copy stay disabled until required fields are filled. Manual prompt edits only replace the auto-assembled text when they differ from the draft.
- **Insert into chat** only seeds the composer draft; the user sends it. If a draft already exists, choose append or replace; replace asks for confirmation. Append uses the host composer API and keeps attachments and quotes. Closing the apply dialog no longer asks to discard fills.
- Without a current session, pick an existing one. If no session is available or the composer is not writable, you can still copy the result. The plugin never auto-creates a session or sends a message.
- Category edits stay pending until Save. Deleting a category moves its templates into permanent **Uncategorized** and does not delete templates. Custom category names are limited to 20 characters.

On first open the library seeds seven theme categories—Web, Image, Video, Data, Office, Content, Automation—plus Uncategorized. Theme categories ship editable sample templates (44 total today, including one Uncategorized general assistant). Samples are Chinese content and are not auto-translated with the UI. Existing persisted libraries are not re-seeded.

### Template library

![Template library](./效果图/01-template-library.png)

### Apply a template

![Apply a template](./效果图/02-use-template.png)

### Create / edit a template

![Create or edit a template](./效果图/03-edit-template.png)

## Data and privacy

Templates, categories, and favorites are stored in the host `storageDomain` global scope under the internal domain `dsh_prompt_hub` (required by the JSON storage backend; the package/folder name remains `dsh-prompt-hub`). Workspaces that share a DSH profile share the library; different profiles stay separate.

Variable values filled while applying a template stay in the current dialog only and are not written back to the library. UI reads and writes use a dedicated `promptHub/execute` RPC, independent of the session, and do not log library results into the session command log. Optional `prompt_hub` tool and `prompt-hub` command entry points exist for explicit programmatic use; those follow the host’s own logging rules when invoked.

Writes use revision checks and a serial queue. Persistence failures do not publish a new state. On concurrent conflict, the current edit is kept and the user must reconcile against the latest content—no silent overwrite.

## Development and checks

```bash
pnpm install --ignore-scripts
pnpm run build
pnpm test
```

The client is built from `ui.js`, `ui.css`, `client-entry.js`, `remote.js`, and `translations.json` into `client.js` with no extra bundler. Host entry is `index.js`; pure data logic lives in `model.js`. Registrations are managed with disposable Cordis effects.

Test coverage:

- Data layer: variable parsing, one-shot substitution, metadata retention, seed samples, concurrent conflict, save-failure rollback, category-delete migration, template copy/favorite/delete, cancel and close.
- Client connection layer: session-less library reads, language snapshot, draft keep/append, blocked states, explicit target, session switch after success, unload cancellation. Uses host API fixtures.
- Live client connectivity: installed Cordis, Client Gateway `/client`, Typert, and Host Gateway—mount inject, first read, save write, revision pass-through, no session args, unload cancel and namespace teardown; also asserts callers without inject cannot access the service.
- RPC integration: real Cordis, TypertRegistry, TypertGatewayService—full plugin load, global RPC, strict parameter bounds, persistence reload, and unload cleanup; this group uses a temporary JSON disk fixture with schema validation.
- Real storage integration: installed Storage, storage-domain, and storage-json—reject legacy hyphenated domains, activate the corrected plugin, confirm Gateway writes land on disk, unload releases the domain, reopen the same backend, and restore in a fresh runtime. Uses an isolated temp directory and does not touch user data. commands/tools only cover registration lifecycle and do not replace GUI acceptance.

## Install

Place this repository on disk, link the local package into the target profile with the DSH package manager, and enable `include:dsh-prompt-hub` in the bundle. The sidebar should then show **Template library**.

For development you can also run in the plugin directory:

```bash
pnpm install --ignore-scripts
pnpm run build
# then link the local package into the web / desktop profile per host docs
```

## License

[MIT](./LICENSE)
