import type { FlowStep, InputValues, Machine } from '../types'
import { Bars } from './visuals'
import { SdBars, SdChips, SdText } from './details'
import { hash, rng } from './util'

/**
 * Toy model of DeepSeek's DSpark (2026): a small drafter guesses a block of tokens,
 * a confidence head decides how many of them are worth checking, and the big model
 * verifies the kept ones in a single pass.
 *
 * Per-position acceptance is a0 · d^(k-1). Tuned so that at block size 7 the average
 * accepted length lands near the paper's Qwen3-4B numbers (GSM8K ≈ 6.1, HumanEval ≈ 5.4,
 * Arena-Hard ≈ 3.3), with the parallel-only drafter about 15–20% lower on maths and code.
 */
const TASKS: Record<string, { a0: number; d: number; context: string; words: string[]; alts: string[] }> = {
  'Maths word problem': {
    a0: 0.95,
    d: 0.985,
    context: '12 bags of 4 apples; half are eaten. How many are left?',
    words: ['so', '12', '×', '4', '=', '48', 'apples', ',', 'and', 'half', 'of', '48', 'is', '24', '.', 'The', 'answer'],
    alts: ['which', '10', '+', '5', 'is', '50', 'in', 'so', 'then', 'all', 'the', '50', 'was', '25', '!', 'So', 'result'],
  },
  'Writing code': {
    a0: 0.92,
    d: 0.975,
    context: 'def count_greater(nums, x):',
    words: ['for', 'i', 'in', 'range', '(', 'len', '(', 'nums', ')', ')', ':', 'if', 'nums', '[', 'i', ']', '>'],
    alts: ['while', 'j', 'of', 'enumerate', '[', 'sum', '[', 'arr', ']', ']', ';', 'for', 'arr', '(', 'j', ')', '<'],
  },
  'Open-ended chat': {
    a0: 0.8,
    d: 0.94,
    context: 'Any ideas for a rainy weekend?',
    words: ['Of', 'course', '!', 'Here', 'are', 'three', 'ideas', 'for', 'a', 'rainy', 'weekend', ':', 'board', 'games', ',', 'baking', 'and'],
    alts: ['No', 'problem', '.', 'These', 'is', 'some', 'tips', 'on', 'the', 'sunny', 'day', '.', 'video', 'night', ';', 'cooking', 'or'],
  },
}

/** Without the Markov head, guesses for later positions ignore earlier ones and drift faster. */
const PARALLEL_PENALTY = 0.965
/** Toy GPU step time: a fixed cost plus a cost per token in the batch (milliseconds). */
const T0 = 20
const T1 = 0.2
/** The production baseline: MTP-1 drafts one token, so each step yields at most two. */
const MTP_ACCEPT = 0.8

const stepMs = (batch: number) => T0 + T1 * batch

function compute(input: InputValues) {
  const taskName = (input.task as string) in TASKS ? (input.task as string) : Object.keys(TASKS)[0]
  const task = TASKS[taskName]
  const gamma = Number(input.block ?? 7)
  const users = Number(input.users ?? 32)
  const markov = input.markov !== false
  const schedule = input.schedule !== false

  const decay = markov ? task.d : task.d * PARALLEL_PENALTY
  const accept = Array.from({ length: gamma }, (_, k) => Math.min(0.99, task.a0 * decay ** k))
  // Survival: the chance that every token up to position j is accepted.
  const survive: number[] = []
  accept.reduce((p, a) => (survive.push(p * a), p * a), 1)
  const tau = (len: number) => 1 + survive.slice(0, len).reduce((s, a) => s + a, 0)
  const throughput = (len: number) => (users * tau(len)) / stepMs(users * (1 + len))

  // Confidence scheduling: keep adding draft tokens while total throughput still rises.
  let len = gamma
  if (schedule) {
    len = 0
    while (len < gamma && throughput(len + 1) > throughput(len)) len++
  }

  // Play out one verification round with a seeded coin per token.
  const rand = rng(hash(`${taskName}|${gamma}|${markov}|${schedule}|${users}`))
  let accepted = 0
  while (accepted < len && rand() < accept[accepted]) accepted++
  const rejected = accepted < len

  const speed = (tau(len) / stepMs(users * (1 + len))) * 1000
  const baseSpeed = ((1 + MTP_ACCEPT) / stepMs(users * 2)) * 1000
  const fixedSpeed = (tau(gamma) / stepMs(users * (1 + gamma))) * 1000

  return { taskName, task, gamma, users, markov, schedule, accept, survive, len, accepted, rejected, tau: tau(len), speed, baseSpeed, fixedSpeed }
}

const pct = (x: number) => `${Math.round(x * 100)}%`

function run(input: InputValues): FlowStep[] {
  const { taskName, task, gamma, users, markov, schedule, survive, len, accepted, rejected, tau, speed, baseSpeed, fixedSpeed } = compute(input)
  const draft = task.words.slice(0, gamma)
  const kept = draft.slice(0, len)
  const good = task.words.slice(0, accepted)
  const wrongTok = task.alts[accepted]
  const fix = task.words[accepted]
  const shownDraft = kept.map((w, i) => (rejected && i === accepted ? wrongTok : w))
  const gain = speed / baseSpeed - 1

  return [
    {
      from: 'prompt',
      to: 'drafter',
      title: 'The big model is slow, one token at a time',
      caption: `A large model normally writes one token per full pass through its weights. Speculative decoding hands the guessing to a small, fast drafter and lets the big model check many guesses at once. The context here: “${task.context}”`,
      parcel: { name: 'Context', fields: [{ k: 'task', v: taskName }, { k: 'last token', v: 'anchor for the draft' }, { k: 'users sharing the GPU', v: String(users) }] },
      memory: { prompt: [{ k: 'task', v: taskName }] },
    },
    {
      from: 'drafter',
      to: 'head',
      title: `One cheap pass guesses ${gamma} positions at once`,
      caption:
        'The drafter is a 5-layer network that reads the big model’s hidden states. Instead of looping, it fills a whole block of masked positions in a single forward pass, giving a set of likely words for every slot. Fast, but each slot is guessed without seeing the others.',
      parcel: { name: 'Parallel guesses', fields: [{ k: 'block size', v: `${gamma} tokens` }, { k: 'forward passes', v: '1' }, { k: 'top guess per slot', v: draft.join(' ') }] },
      memory: { drafter: [{ k: 'block', v: `${gamma} slots` }] },
    },
    {
      from: 'head',
      to: 'confidence',
      title: markov ? 'A tiny head stitches the guesses together left to right' : 'Slots are picked independently (no Markov head)',
      caption: markov
        ? 'DSpark’s key addition: a lightweight “Markov head” samples the block one token at a time, nudging each slot by the token just chosen before it. It costs almost nothing but stops mismatched mixes. Parallel-only drafters can blend “of course” and “no problem” into “of problem”.'
        : 'Each slot is sampled on its own. When two continuations are both likely (“of course” or “no problem”), the drafter can mix them into nonsense like “of problem”. The big model rejects those, so drafts end sooner. Turn the Markov head back on to compare.',
      parcel: { name: 'Draft block', fields: [{ k: 'tokens', v: draft.join(' ') }, { k: 'sampling', v: markov ? 'left to right, each sees the one before' : 'all slots independent' }] },
      memory: { head: [{ k: 'draft', v: draft.slice(0, 4).join(' ') + '…' }] },
    },
    {
      from: 'confidence',
      to: 'target',
      title: schedule ? `Confidence says: send ${len} of ${gamma}` : `Scheduling off: send all ${gamma}`,
      caption: schedule
        ? `A confidence head estimates how likely each token is to survive checking. Chances multiply along the block, so later tokens are riskier. The scheduler keeps adding tokens only while the GPU’s total output still rises. With ${users} user${users > 1 ? 's' : ''} sharing the batch, ${len === gamma ? 'there is spare room, so the whole block goes' : 'every extra token slows everyone down, so the tail is cut'}.`
        : 'Every drafted token is sent for checking, no matter how unlikely it is to survive. When the GPU is busy, tokens that will be rejected waste batch space other users could have had.',
      parcel: {
        name: 'Chance each token survives',
        fields: [{ k: 'first token', v: pct(survive[0]) }, { k: `token ${gamma}`, v: pct(survive[gamma - 1]) }, { k: 'sent to verify', v: `${len} tokens` }, { k: 'expected per step', v: `${tau.toFixed(2)} tokens` }],
        visual: <Bars items={survive.map((s, i) => [`#${i + 1}${i < len ? '' : ' (cut)'}`, s] as [string, number])} max={1} />,
      },
      memory: { confidence: [{ k: 'send', v: `${len} / ${gamma}` }] },
    },
    {
      from: 'target',
      to: 'output',
      title: rejected ? `Big model accepts ${accepted}, rejects “${wrongTok}”` : `Big model accepts all ${len}`,
      caption: rejected
        ? `The big model reads the context plus all ${len} drafted tokens in one pass and checks each against its own probabilities. The first ${accepted} pass. “${wrongTok}” fails, so it and everything after it are thrown away, and the big model supplies its own token, “${fix}”, instead. The output is exactly what the big model would have written alone.`
        : `The big model reads all ${len} drafted tokens in one pass and every one matches what it would have chosen. As a bonus it adds one more token of its own from the same pass.`,
      parcel: {
        name: 'Verification',
        fields: [
          { k: 'checked', v: shownDraft.join(' ') || '(nothing)' },
          { k: 'accepted', v: good.join(' ') || '(none)' },
          { k: rejected ? 'big model’s fix' : 'bonus token', v: rejected ? fix : task.words[len] ?? '…' },
          { k: 'tokens this pass', v: String(accepted + 1) },
        ],
      },
      memory: { target: [{ k: 'accepted', v: `${accepted} + 1` }], output: [{ k: 'new text', v: [...good, rejected ? fix : task.words[len] ?? ''].join(' ') }] },
    },
    {
      from: 'output',
      to: 'prompt',
      title: `${Math.round(speed)} tokens/s per user`,
      caption: `On average each big-model pass now yields ${tau.toFixed(2)} tokens instead of about ${(1 + MTP_ACCEPT).toFixed(1)} with DeepSeek’s earlier one-token drafter (MTP-1), so each user’s reply streams ${gain >= 0 ? `${Math.round(gain * 100)}% faster` : `${Math.round(-gain * 100)}% slower`} in this toy.${schedule ? '' : ` Without scheduling the fixed block gives ${Math.round(fixedSpeed)} tokens/s.`} DeepSeek reported 60–85% faster per-user speed on V4-Flash and 57–78% on V4-Pro at the same total throughput.`,
      parcel: {
        name: 'Per-user speed (toy GPU)',
        fields: [{ k: 'DSpark', v: `${Math.round(speed)} tok/s` }, { k: 'MTP-1 baseline', v: `${Math.round(baseSpeed)} tok/s` }, { k: 'tokens per pass', v: tau.toFixed(2) }],
        visual: <Bars items={[['MTP-1', baseSpeed], ['DSpark', speed]]} highlight="DSpark" />,
      },
      memory: { prompt: [{ k: 'task', v: taskName }, { k: 'speed', v: `${Math.round(speed)} tok/s` }] },
    },
  ]
}

function details(input: InputValues) {
  const { task, gamma, markov, survive, len, accepted, rejected, speed, baseSpeed } = compute(input)
  return {
    prompt: <SdText text={task.context} max={26} y={12} />,
    drafter: <SdText text={`${gamma} slots in 1 pass`} strong y={12} />,
    head: <SdChips items={task.words.slice(0, Math.min(gamma, 6))} width={176} max={6} />,
    confidence: <SdBars items={survive.slice(0, Math.min(gamma, 4)).map((s, i) => [`#${i + 1}`, s] as [string, number])} width={160} max={1} format={pct} highlight={`#${Math.min(len, 4)}`} />,
    target: <SdText text={rejected ? `${accepted} kept, 1 fixed` : `all ${len} kept + 1`} strong y={12} />,
    output: (
      <>
        <SdText text={`${Math.round(speed)} tok/s per user`} strong y={12} />
        <SdText text={`MTP-1: ${Math.round(baseSpeed)} · ${markov ? 'Markov head on' : 'no Markov head'}`} y={30} />
      </>
    ),
  }
}

export const dsparkMachine: Machine = {
  id: 'dspark',
  era: 'engineering',
  year: 2026,
  name: 'DSpark (speculative decoding)',
  oneLiner: 'DeepSeek’s speed trick: a small drafter guesses a block of tokens, a confidence head trims it, and the big model checks them all in one pass.',
  groups: [
    { label: 'Drafter (small)', x: 220, y: 40, w: 220, h: 412, tone: 'purple' },
    { label: 'Scheduler', x: 455, y: 40, w: 210, h: 412, tone: 'orange' },
    { label: 'Target model (big)', x: 680, y: 40, w: 210, h: 412, tone: 'teal' },
  ],
  stations: [
    { id: 'prompt', name: 'Context', role: 'The text so far; its last token anchors the next draft.', x: 110, y: 230, w: 170, h: 84, tone: 'blue', icon: 'doc' },
    { id: 'drafter', name: 'Parallel drafter', role: 'One cheap forward pass proposes every slot in the block at once.', x: 330, y: 130, w: 190, h: 66, tone: 'purple', icon: 'layers' },
    { id: 'head', name: 'Markov head', role: 'Samples the block left to right so each token fits the one before.', x: 330, y: 340, w: 190, h: 84, tone: 'purple', icon: 'route' },
    { id: 'confidence', name: 'Confidence scheduler', role: 'Predicts which tokens will survive and decides how many to send.', x: 560, y: 230, w: 180, h: 96, tone: 'orange', icon: 'chart' },
    { id: 'target', name: 'Verify in one pass', role: 'The big model checks every drafted token together and keeps the matching prefix.', x: 785, y: 130, w: 190, h: 66, tone: 'teal', icon: 'check' },
    { id: 'output', name: 'Accepted text', role: 'Accepted tokens plus one from the big model; identical to decoding alone.', x: 785, y: 340, w: 190, h: 84, tone: 'green', icon: 'tokens' },
  ],
  wires: [
    ['prompt', 'drafter'],
    ['drafter', 'head'],
    ['head', 'confidence'],
    ['confidence', 'target'],
    ['target', 'output'],
    { from: 'output', to: 'prompt', label: 'append & repeat', route: 'below' },
  ],
  inputs: [
    { key: 'task', label: 'Task', kind: 'select', options: Object.keys(TASKS) },
    { key: 'block', label: 'Draft block size', kind: 'slider', min: 2, max: 16, unit: 'tokens' },
    { key: 'users', label: 'Users sharing the GPU', kind: 'slider', min: 1, max: 256 },
    { key: 'markov', label: 'Markov head', kind: 'toggle' },
    { key: 'schedule', label: 'Confidence scheduling', kind: 'toggle' },
  ],
  defaults: { task: 'Maths word problem', block: 7, users: 32, markov: true, schedule: true },
  run,
  details,
}
