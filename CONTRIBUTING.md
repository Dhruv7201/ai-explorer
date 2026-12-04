# Contributing to AI Explorer

Thanks for helping! AI Explorer aims to be the clearest and most **accurate** visual explanation of how AI works. Every contribution should serve that aim.

## Ways to help

- **Report an error.** If a caption, number or diagram is wrong or misleading, open an issue and include a source if you can.
- **Improve an explanation.** Clearer wording, better defaults, a more useful input.
- **Add a topic.** Please open an issue first so we can agree on scope and the station layout.
- **Fix bugs.** Rendering, mobile layout, accessibility, performance.
- **Improve further reading.** Better papers, articles or per-station links in `src/machines/links.ts`.

## Development setup

You need Node.js 22+ and npm.

```bash
git clone https://github.com/<your-username>/ai-explorer.git
cd ai-explorer
npm install
npm run dev
```

Before you open a pull request, run:

```bash
npm run typecheck   # must pass
npm run build       # must succeed, including prerendering
```

Optional lint (the config is in `.oxlintrc.json`):

```bash
npx oxlint
```

## Workflow

1. Fork the repo and create a branch from `main`: `git checkout -b add-topic-xyz` or `fix-attention-caption`.
2. Keep each pull request to one topic or one fix.
3. Write commit messages in the imperative, like the existing history: `Add KV cache topic`, `Fix mobile layout on small screens`.
4. Open a pull request and fill in the template. For visual changes, include a screenshot or short recording, on desktop and on mobile if layout is affected.

## Adding a new topic

A topic is one `Machine` object (types in `src/types.ts`). A small, complete example to copy is `src/machines/kvcache.tsx`.

### 1. Create `src/machines/<topic>.tsx`

```tsx
import type { FlowStep, InputValues, Machine } from '../types'
import { SdText } from './details'

function run(input: InputValues): FlowStep[] {
  const n = Number(input.size ?? 4)
  return [
    {
      from: 'input',
      to: 'model',
      title: `${n} items arrive`,
      caption: 'One or two plain sentences on what happens on this wire, and why.',
      parcel: { name: 'Batch', fields: [{ k: 'items', v: String(n) }] },
      memory: { model: [{ k: 'seen', v: String(n) }] },
    },
    // …more steps
  ]
}

export const myTopicMachine: Machine = {
  id: 'my-topic',            // URL slug: /my-topic. Lowercase, hyphenated, never change once published.
  era: 'engineering',        // 'classic' | 'ml' | 'neural' | 'transformers' | 'engineering'
  year: 2024,                // when the idea appeared; sets the order within an era
  name: 'My topic',
  oneLiner: 'One sentence that says what it is and why it matters.',
  stations: [
    { id: 'input', name: 'Input', role: 'What this part does, in one sentence.', x: 150, y: 230, tone: 'blue', icon: 'doc' },
    { id: 'model', name: 'Model', role: 'What this part does, in one sentence.', x: 450, y: 230, tone: 'purple', icon: 'brain' },
  ],
  wires: [['input', 'model']],
  inputs: [{ key: 'size', label: 'Items', kind: 'slider', min: 1, max: 10 }],
  defaults: { size: 4 },
  run,
  details: (input) => ({ model: <SdText text={`${input.size} items`} strong y={12} /> }),
}
```

### 2. Register it in `src/machines/index.ts`

Import it and add it to the `MACHINES` array. The list is sorted by era and year automatically.

### 3. Add further reading in `src/machines/links.ts`

Add `main` links for the whole topic (the original paper first, where there is one) and one link in `parts` **for each station id**. Use the helpers at the top of that file: `wiki`, `arxiv`, `doi`, `web`.

### 4. Check it

- Step through every step with the default inputs, then with extreme input values (min and max of each slider, every select option).
- Check the layout at desktop width and on a narrow phone screen.
- Run `npm run build` and open `dist/my-topic.html` with `npm run preview`.

## Content guidelines

These matter more than code style.

- **Be correct.** Numbers come from real computation in `run`, not hard-coded results that ignore the inputs. When you simplify, say so in the caption ("in a real model this is 4,096 numbers; we show 8").
- **Use plain language.** Write for a curious beginner. Define a term the first time you use it. Prefer short sentences.
- **One idea per step.** The caption explains what moves on this wire and why it matters.
- **Cite sources.** Link the original paper and reputable explanations. No paywalled or SEO-spam links.
- **Keep `run` pure.** It takes the inputs and returns steps: no randomness without a fixed seed, no network calls, no global state. The same inputs must always give the same steps, because pages are prerendered.
- **Keep inputs meaningful.** Each input should change something the reader can see, and the defaults should show the interesting case.

## Code style

- TypeScript, strict. Don't use `any` where a real type is easy.
- Follow the patterns in the existing files: function components, hand-drawn SVG, and the shared helpers in `visuals.tsx`, `details.tsx` and `util.ts`.
- **No new runtime dependencies** without discussing it in an issue first. The project deliberately ships only React.
- Station coordinates are the box **centre** on the 900 × 460 canvas. Keep boxes inside it and away from each other.
- Keep the topic `id` stable: it is the public URL.

## Reporting bugs

Open an issue with:

- the topic URL and the input values
- what you expected and what happened
- browser, OS and screen size (for layout bugs)
- a screenshot, if it helps

## Code of Conduct

By taking part, you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
