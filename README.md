# AI Explorer

**How AI works, step by step.** AI Explorer is a set of free, interactive, visual explainers. Each topic is drawn as a small "machine": boxes (stations) joined by wires. You change the input and step through what travels along each wire and what every part holds at that moment.

It covers about 45 topics, from ELIZA and A* search through neural networks and transformers to RAG, agents, KV caches and speculative decoding. There is no sign-up, no tracking and no backend.

## Topics

| Era | Topics |
| --- | --- |
| **Classic AI** | ELIZA chatbot · Expert system · A* search · Game-tree search |
| **ML basics** | Linear regression · PCA · Model evaluation · K-means · Logistic regression · Nearest neighbours · Overfitting & regularization · Decision tree · Support vector machine · Spam filter (naive Bayes) · Random forest · Gradient boosting |
| **Neural networks** | Neural network basics · Perceptron · Backpropagation · LSTM · Convolutional network · Word vectors · Reinforcement learning (Q-learning) · GAN |
| **Transformers & LLMs** | Tokenization (BPE) · Transformer · Attention, step by step · Diffusion · RLHF · Vision-language model · JEPA · Mixture of experts · Reasoning model |
| **AI engineering** | KV cache · Sampling settings · Embeddings & vector search · Few-shot prompting · Retrieval (RAG) · LoRA fine-tuning · Prompt injection · Quantization · Tool-using agent · Model Context Protocol · DSpark (speculative decoding) |

Every topic has its own URL (for example `/transformer` or `/kv-cache`) and a further-reading list: papers and articles for the whole topic, plus a link for each station.

## Features

- **Interactive inputs.** Sliders, dropdowns, toggles, text fields and chips change what the machine computes, live.
- **Step-by-step flow.** Each step shows the parcel moving between two stations, a caption that explains it, and what each station remembers.
- **Live mini-visuals.** Stations draw small charts, chips and numbers that react to the inputs.
- **Fast and indexable.** Every topic is prerendered to real HTML with its own title, description, Open Graph tags, JSON-LD and sitemap entry.
- **Works on phones.** The layout adapts to small screens.

## Tech stack

- [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Vite](https://vite.dev) for dev and build, plus an SSR build for prerendering
- Hand-written SVG for diagrams. There is no chart or UI library.
- Deployed as a static site on [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) (`wrangler.jsonc`)

## Getting started

You need **Node.js 22+** and npm.

```bash
git clone https://github.com/Dhruv7201/ai-explorer.git
cd ai-explorer
npm install
npm run dev
```

Then open the URL Vite prints, usually http://localhost:5173.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the dev server with hot reload |
| `npm run typecheck` | Type-checks the project with `tsc -b` |
| `npm run build` | Builds the client and the SSR bundle, then prerenders every page into `dist/` |
| `npm run preview` | Serves the built `dist/` locally |

### Building for production

```bash
SITE_URL=https://your-domain.example npm run build
```

`SITE_URL` is optional. When it is set, the build adds canonical links, share images (`og:image`) and `sitemap.xml`. Without it, the build skips those and prints a warning.

The build writes `dist/<topic>.html` for every topic, plus `404.html`, `robots.txt` and `sitemap.xml`. To deploy to Cloudflare, run `npx wrangler deploy`.

## Project structure

```
src/
  App.tsx              App shell, routing between home and topics
  main.tsx             Client entry (hydrates prerendered HTML)
  entry-server.tsx     SSR entry used by the prerender script
  types.ts             The Machine / Station / FlowStep types that every topic implements
  seo.ts               Page titles, descriptions and meta tags
  components/
    Explorer.tsx       The topic page: inputs, diagram, step controls, further reading
    Diagram.tsx        SVG renderer for stations, wires, groups and parcels
    ui.tsx, icons.tsx  Shared UI pieces and station icons
  machines/
    index.ts           Registry of all topics, and the list of eras
    <topic>.tsx        One file per topic
    links.ts           Further-reading links per topic and per station
    visuals.tsx        Visuals shown inside a parcel (bars, grids, …)
    details.tsx        Mini-visuals drawn inside stations (SdText, SdBars, SdChips, …)
scripts/
  prerender.mjs        Writes the static HTML pages, sitemap, robots.txt and 404
public/                Icons, manifest and the share image
```

## How a topic works

Each topic is a single `Machine` object (see `src/types.ts`):

- `stations`: the boxes, placed on a 900 × 460 canvas
- `wires`: the connections between stations
- `inputs` and `defaults`: the controls the reader can change
- `run(input)`: a **pure function** that returns the list of `FlowStep`s for those inputs. Each step names the wire it travels, a title and caption, the parcel's fields, and what stations remember.
- `details(input)` (optional): live mini-visuals inside stations
- `backdrop(input, step)` (optional): custom artwork drawn under the stations

To add a topic: write `src/machines/<topic>.tsx`, register it in `src/machines/index.ts`, and add its reading list to `src/machines/links.ts`. [CONTRIBUTING.md](CONTRIBUTING.md) walks through it.

## Contributing

Contributions are welcome: new topics, fixes to explanations, accessibility and mobile improvements, and bug fixes. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

If an explanation is wrong or unclear, please [open an issue](https://github.com/Dhruv7201/ai-explorer/issues). Accuracy matters more than anything else here.

## Security

To report a vulnerability, see [SECURITY.md](SECURITY.md). Please don't open a public issue for it.

## License

[MIT](LICENSE) © Dhruv Modi
