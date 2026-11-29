# AGENTS.md — working on SceNoCo's shared packages

> Orientation for an AI agent **modifying this repository**. For writing a renderer package, read
> [`packages/kernel/README.md`](packages/kernel/README.md). For why a piece of the design is the way it is, read the doc comment
> above it — that is where it lives.

## What this is

A workspace of the packages every renderer shares, released together at one version:

- `packages/kernel` — `@scenoco/kernel`, below.
- `packages/tools` — `@scenoco/tools`: the scene check (`run`, which each renderer's `scenoco` command
  calls), `scene-edit.ts` (the editor's byte-preserving read/write of a scene file), `definitions.ts`
  (fields as the project declares them) and `scenoco()`, the Vite plugin a renderer's preset wraps with
  its JSX runtime and what to dedupe (`RendererPreset`).
- `packages/editor` — `@scenoco/editor`: the editor's interface, one self-contained module (React bundled
  in) the running game's page loads from `/__scenoco/editor.js`. It reaches the game only through the
  kernel's `EditHost`; nothing in it is a renderer's.

`@scenoco/kernel` is everything SceNoCo does, with no renderer: behaviours, the frame (`play`,
`simulate`), scenes, prefabs and TSX, tweens, `Input`, `Random`, `QualitySettings`, `UIDocument`, the
bridge and the editor's model side. A renderer's package — `@scenoco-three/core` for three.js
([scenoco-three](https://github.com/RomaRogov/scenoco-three)), scenoco-pixi next — implements one
interface, `RendererPort` (`src/port.ts`), binds it, names its classes by merging `interface Renderer`
(`src/kernel/renderer.ts`), and re-exports the kernel. Games import the renderer's package, never this.

## The rules

- **No renderer import, ever.** `npm run typecheck` checks the kernel with `Renderer` empty; code that
  needs more of a node than `BaseNode` asks the port.
- **The kernel never calls a method on a renderer value.** `port.values` (`clone`, `mix`, `sum`,
  `assign`) moves and writes them; the kernel keeps only the `set`/`setScalar` shorthand rule
  (`src/kernel/assign.ts`).
- **Nothing is registered and nothing is looked up by name.** A tag's attributes come from the class's
  declared properties and its constructor's options; there is no table to add to.
- **Annotate what a declaration file must keep generic.** A field typed from `Renderer` (`Node`,
  `SceneOf`, `Vector2Of`) needs an explicit type, or `tsc` freezes the fallback into the `.d.ts`.
- **A change to `RendererPort` is a change to every renderer.** Update the README's port table, the
  test port in `packages/kernel/tests/renderer-neutral.test.ts`, and say what each renderer's package must now do.
- **Unity's names, the renderer's objects.** A SceNoCo-only concept is a cost a model pays in lookups.
- **A refusal is a message** naming where and the exact text to write instead.
- **Comments carry the *why*.** Keep them short and concrete.

## Map

| Where | What |
| --- | --- |
| `packages/kernel/src/port.ts` | `RendererPort`, `bindRenderer`, `port()` |
| `packages/kernel/src/kernel/` | `Behaviour`, the registry, lifecycle, `Runtime`, events, coroutines, `Time`, `System` |
| `packages/kernel/src/jsx.ts` `packages/kernel/src/provenance.ts` | TSX to the renderer's objects, `prefab`, `ref`, attribute types |
| `packages/kernel/src/play.ts` `packages/kernel/src/simulate.ts` `packages/kernel/src/scenes.ts` | a game on the renderer's view, a stepped one for tests, `SceneManager`, `instantiate` |
| `packages/kernel/src/tween/` | `Tween`, `Ease`, the `do…` node tweens over the port's transforms |
| `packages/kernel/src/input/` | `Input`: keys, pointer, named axes |
| `packages/kernel/src/host.ts` `packages/kernel/src/bridge/` `packages/kernel/src/editor/` | what the editor and `window.__scenoco` do to a running game |
| `packages/kernel/src/index.ts` `packages/kernel/src/internal.ts` | the public entry, and what a renderer's package reaches in with |

## Inside the editor

`packages/editor/src`: the interface only, for every renderer. It reaches the game through the kernel's `EditHost` and the
files through the dev server, and keeps what it knows in a `Model` the interface reads.

| Where | What |
| --- | --- |
| `index.tsx` | `mount`: the panel beside the game, its parts wired; `page.ts` fits the page beside it, `keys.ts` the shortcuts |
| `model/Model.ts` | `Model`: the editor's state as the interface uses it — selection's view, changes, prefab mode, settings — over the parts below |
| `model/types.ts` | what the interface draws: `View`, `Tag`, `Attr` and their words |
| `model/values.ts` | a value as shown, as live and as written, and which values are editable (`kindOf`, `listItem`) |
| `model/view.ts` | `Reader`: a node as the TSX that made it, and where each attribute is written or why not |
| `model/history.ts` | `History`: every change — live at once, unsaved until Save, undone and redone |
| `model/server.ts` | `SceneFiles`: the dev server's answers about scene files — elements, types, links — and its writes |
| `model/structure.ts` `model/settings.ts` | Duplicate and Delete; what this browser keeps |
| `ui/` | React: `App` lays out `Toolbar`, `Tree`, `Inspector`; a tag is `Lines`, a value `fields` or, read-only, `Shown` |

Words of its own, each defined in `model/types.ts`:
- **written** — the file writes the attribute; **unsaved** — changed since the last Save.
- **live only** — a change the file does not take (spawned, made in code), and why; **locked** — shown,
  not edited: what a prefab is made of, outside prefab mode.
- **wide** — every copy of the prefab takes the change; **stage** — the prefab being edited, prefab mode.
- **prop**, **arg** — a prop of a function's tag (setting it calls the function again), one item of `args`.

## Build, check, test

```bash
npm install
npm run build
npm run typecheck
npm test
```

Done means typecheck clean, tests green, build passes, and the renderer packages still pass theirs
against this build (`npm link` or a packed tarball) before a release.

A release is a tag: `git tag vX.Y.Z && git push origin vX.Y.Z` runs `.github/workflows/release.yml`,
which publishes every package here at the version in its `package.json`; they share one version. The
renderer packages pin it exactly; publish these first.
