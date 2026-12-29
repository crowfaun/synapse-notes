import type { Flashcard, Folder, Page, Tile, Workspace } from './types';
import { DAY_MS } from './srs';

const now = Date.now();

function tile(partial: Partial<Tile> & Pick<Tile, 'id' | 'type' | 'x' | 'y' | 'w' | 'h'>): Tile {
  return partial;
}

export const MAIN_TILE_ID = 'main';

/** Estimate a comfortable height for a note tile from its markdown. */
export function estimateNoteHeight(markdown: string): number {
  const lines = markdown.split('\n');
  let h = 96;
  for (const line of lines) {
    if (!line.trim()) h += 10;
    else if (/^#{1,4}\s/.test(line)) h += 40;
    else if (/^\s*\|/.test(line)) h += 34;
    else if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) h += 28;
    else h += Math.ceil(line.length / 58) * 24 + 6;
  }
  return Math.max(260, Math.min(1400, Math.round(h)));
}

function page(p: Partial<Page> & Pick<Page, 'id' | 'title' | 'folderId'> & { content: string }): Page {
  const { content, ...rest } = p;
  const main: Tile = {
    id: MAIN_TILE_ID,
    type: 'note',
    x: 0,
    y: 0,
    w: 560,
    h: estimateNoteHeight(content),
    content,
  };
  const others = (rest.tiles ?? []).map((t) => ({ ...t, x: t.x + 600 }));
  return {
    tags: [],
    viewX: 0,
    viewY: 0,
    createdAt: now,
    updatedAt: now,
    ...rest,
    tiles: [main, ...others],
  };
}

function card(c: Partial<Flashcard> & Pick<Flashcard, 'id' | 'pageId' | 'front' | 'back'>): Flashcard {
  return {
    ease: 2.5,
    interval: 0,
    reps: 0,
    lapses: 0,
    due: now,
    createdAt: now,
    ...c,
  };
}

const folders: Folder[] = [
  { id: 'f-found', name: 'Foundations', parentId: null, color: 'indigo' },
  { id: 'f-anat', name: 'Anatomy', parentId: 'f-found', color: 'rose' },
  { id: 'f-phys', name: 'Physiology', parentId: 'f-found', color: 'teal' },
  { id: 'f-cardio', name: 'Cardiovascular', parentId: null, color: 'rose' },
  { id: 'f-pharm', name: 'Pharmacology', parentId: null, color: 'amber' },
  { id: 'f-neuro', name: 'Neurology', parentId: null, color: 'violet' },
  { id: 'f-clinical', name: 'Clinical Skills', parentId: null, color: 'slate' },
];

const pages: Page[] = [
  page({
    id: 'p-hf',
    title: 'Heart Failure',
    folderId: 'f-cardio',
    tags: ['cardiology', 'high-yield'],
    content: `# Heart Failure

**Heart failure (HF)** is a clinical syndrome in which the heart cannot deliver enough output to meet the body's metabolic demands — or can only do so at elevated filling pressures.

## Classification
- **HFrEF** — reduced ejection fraction (< 40%). Systolic dysfunction; dilated ventricle.
- **HFmrEF** — mildly reduced (40–49%).
- **HFpEF** — preserved ejection fraction (≥ 50%). Diastolic dysfunction; stiff, non-compliant ventricle.

## Core pathophysiology
A drop in cardiac output triggers compensatory neurohormonal activation:
1. [[Renin-Angiotensin-Aldosterone System]] → vasoconstriction + sodium/water retention
2. Sympathetic nervous system → ↑ HR and contractility, ↑ myocardial oxygen demand
3. Ventricular remodelling → progressive dilation and fibrosis

These compensations help acutely but are maladaptive chronically — which is why the mainstay of therapy is *blocking* them.

## Management pillars (HFrEF)
| Drug class | Example | Main effect |
| --- | --- | --- |
| ACE inhibitor / ARB / ARNI | Enalapril, Sacubitril-valsartan | ↓ afterload, ↓ remodelling |
| [[Beta Blockers]] | Bisoprolol, Carvedilol | ↓ sympathetic drive, ↓ mortality |
| MRA | Spironolactone | ↓ fibrosis, K⁺-sparing diuretic |
| SGLT2 inhibitor | Dapagliflozin | ↓ hospitalisation, cardiorenal protection |

Symptomatic relief: [[Loop Diuretics]] for congestion.

> [!tip] High-yield
> The four pillars each reduce mortality. Diuretics only relieve symptoms — they do **not** improve survival.

## See also
- [[Cardiac Cycle]] — how filling and ejection fail
- [[Frank-Starling Law]] — why a dilated ventricle eventually decompensates
- [[Ejection Fraction]] — how we measure it
- [[Hypertension]] — the most common cause of HFpEF
`,
    tiles: [
      tile({
        id: 't-hf-1',
        type: 'note',
        x: 40,
        y: 40,
        w: 360,
        h: 300,
        title: 'HFrEF vs HFpEF',
        content: `### HFrEF (systolic)
- **EF < 40%**
- Dilated ventricle, thin walls
- Causes: ischaemic heart disease, dilated cardiomyopathy, [[Hypertension]]

### HFpEF (diastolic)
- **EF ≥ 50%**
- Concentric hypertrophy, stiff ventricle
- Causes: [[Hypertension]], diabetes, obesity, amyloidosis`,
      }),
      tile({
        id: 't-hf-2',
        type: 'callout',
        x: 440,
        y: 40,
        w: 320,
        h: 170,
        tone: 'rose',
        title: 'Exam pearl',
        content: 'A patient with HFrEF should be on **all four pillars** before considering an ICD. Ask about [[Beta Blockers]] and [[Loop Diuretics]] first.',
      }),
      tile({
        id: 't-hf-3',
        type: 'flashcards',
        x: 440,
        y: 240,
        w: 320,
        h: 260,
        cardIds: ['c-hf-1', 'c-hf-2', 'c-hf-3'],
      }),
      tile({
        id: 't-hf-4',
        type: 'checklist',
        x: 40,
        y: 370,
        w: 360,
        h: 230,
        title: 'Ward-round checklist',
        items: [
          { id: 'i1', text: 'Assess volume status (JVP, oedema, weight)', done: true },
          { id: 'i2', text: 'Review echo — EF and wall motion', done: true },
          { id: 'i3', text: 'Check renal function & K⁺ before MRA', done: false },
          { id: 'i4', text: 'Titrate beta blocker every 2 weeks', done: false },
          { id: 'i5', text: 'Discuss device therapy if EF stays < 35%', done: false },
        ],
      }),
      tile({
        id: 't-hf-5',
        type: 'link',
        x: 800,
        y: 40,
        w: 300,
        h: 130,
        label: 'ESC Heart Failure Guidelines',
        url: 'https://www.escardio.org/Guidelines/Clinical-Practice-Guidelines/Acute-and-Chronic-Heart-Failure',
      }),
    ],
  }),
  page({
    id: 'p-cycle',
    title: 'Cardiac Cycle',
    folderId: 'f-cardio',
    tags: ['physiology', 'cardiology'],
    content: `# Cardiac Cycle

The sequence of pressure and volume changes during one heartbeat (~0.8 s at 75 bpm).

## Phases
1. **Atrial systole** — "atrial kick" adds the last ~20% of ventricular filling.
2. **Isovolumetric contraction** — ventricles contract, all valves closed. S1 = mitral + tricuspid closure.
3. **Rapid & reduced ejection** — aortic and pulmonary valves open.
4. **Isovolumetric relaxation** — all valves closed again. S2 = aortic + pulmonary closure.
5. **Passive filling** — most ventricular filling happens here.

## Pressure–volume loop
- End-diastolic volume (EDV) → stroke volume → end-systolic volume (ESV)
- [[Ejection Fraction]] = SV / EDV
- Slope of the end-systolic pressure–volume relationship ≈ contractility

## Links
- [[Heart Failure]] — where the loop shifts right and flattens
- [[Frank-Starling Law]] — preload dependence of stroke volume
- [[Valvular Heart Disease]] — murmurs arise from turbulent flow across abnormal valves
`,
    tiles: [
      tile({
        id: 't-cy-1',
        type: 'callout',
        x: 40,
        y: 40,
        w: 340,
        h: 160,
        tone: 'teal',
        title: 'Memory hook',
        content: '**S1** = "LUB" at the start of systole (AV valves close). **S2** = "DUB" at the start of diastole (semilunar valves close).',
      }),
      tile({
        id: 't-cy-2',
        type: 'flashcards',
        x: 420,
        y: 40,
        w: 340,
        h: 240,
        cardIds: ['c-cy-1', 'c-cy-2'],
      }),
    ],
  }),
  page({
    id: 'p-fs',
    title: 'Frank-Starling Law',
    folderId: 'f-phys',
    tags: ['physiology', 'cardiology'],
    content: `# Frank-Starling Law

Within physiological limits, the heart pumps **the volume it receives**: increased venous return stretches cardiac myocytes, which increases the force of contraction.

## Mechanism
- Stretch → optimal actin–myosin overlap → more cross-bridges
- Stretch → ↑ troponin C calcium sensitivity

## Clinical relevance
- Explains why a fluid bolus can raise cardiac output in hypovolaemia.
- In [[Heart Failure]], the curve is **flattened and shifted down**: a dilated ventricle is already over-stretched, so extra preload mostly causes congestion rather than more output.
- Afterload (see [[Hypertension]]) reduces stroke volume independently of preload.
`,
    tiles: [
      tile({
        id: 't-fs-1',
        type: 'note',
        x: 40,
        y: 40,
        w: 360,
        h: 220,
        title: 'Curve sketch',
        content: `\`\`\`
Stroke
volume
  |        ____ plateau
  |      /
  |    /
  |  /
  | /
  |/__________ EDV (preload)
\`\`\`
Normal heart: steep then plateau. Failing heart: flatter, lower.`,
      }),
    ],
  }),
  page({
    id: 'p-bb',
    title: 'Beta Blockers',
    folderId: 'f-pharm',
    tags: ['pharmacology', 'cardiology'],
    content: `# Beta Blockers

Competitive antagonists at β-adrenergic receptors. Cardioselective agents (β₁) include **bisoprolol, metoprolol, atenolol**; non-selective include **propranolol, carvedilol** (also α₁).

## Mechanism
Block [[Beta-1 Receptors]] in the heart → ↓ heart rate, ↓ contractility, ↓ conduction at the AV node → ↓ myocardial oxygen demand.

## Indications
- [[Heart Failure]] (bisoprolol, carvedilol, metoprolol succinate — mortality benefit)
- [[Hypertension]]
- Angina, post-MI, atrial fibrillation rate control
- Thyrotoxicosis, essential tremor, migraine prophylaxis

## Adverse effects
- Bradycardia, hypotension, fatigue
- Bronchospasm (non-selective — avoid in asthma)
- Masking of hypoglycaemia symptoms in diabetes
- Rebound tachycardia on abrupt withdrawal

> [!warning] Don't start in acute decompensation
> Begin beta blockers only once the patient is **euvolaemic**. Starting during congestion can precipitate cardiogenic shock.
`,
    tiles: [
      tile({
        id: 't-bb-1',
        type: 'flashcards',
        x: 40,
        y: 40,
        w: 340,
        h: 260,
        cardIds: ['c-bb-1', 'c-bb-2', 'c-bb-3'],
      }),
      tile({
        id: 't-bb-2',
        type: 'note',
        x: 420,
        y: 40,
        w: 360,
        h: 250,
        title: 'Cardioselective vs non-selective',
        content: `**β₁-selective** (bisoprolol, metoprolol, atenolol)
- Safer in asthma / COPD
- Less peripheral vasoconstriction

**Non-selective** (propranolol, carvedilol, labetalol)
- Also block β₂ → bronchospasm, ↓ glycogenolysis
- Carvedilol & labetalol also block α₁ → vasodilation`,
      }),
    ],
  }),
  page({
    id: 'p-loop',
    title: 'Loop Diuretics',
    folderId: 'f-pharm',
    tags: ['pharmacology', 'renal'],
    content: `# Loop Diuretics

**Furosemide, bumetanide, torsemide** — the most potent diuretics.

## Mechanism
Inhibit the **Na⁺/K⁺/2Cl⁻ cotransporter (NKCC2)** in the thick ascending limb of the [[Nephron]]. This abolishes the medullary concentration gradient → large-volume diuresis.

## Effects
- ↑ Excretion of Na⁺, K⁺, Cl⁻, Ca²⁺, Mg²⁺
- Venodilation (useful in acute pulmonary oedema before diuresis begins)

## Adverse effects
- Hypokalaemia, hypomagnesaemia, hypocalcaemia
- Metabolic alkalosis
- Ototoxicity (especially with rapid IV push)
- Hyperuricaemia → gout

## Use in heart failure
First-line for **congestion** in [[Heart Failure]]. They relieve symptoms but do not improve mortality — unlike [[Beta Blockers]].
`,
    tiles: [
      tile({
        id: 't-lp-1',
        type: 'flashcards',
        x: 40,
        y: 40,
        w: 340,
        h: 240,
        cardIds: ['c-lp-1', 'c-lp-2'],
      }),
      tile({
        id: 't-lp-2',
        type: 'callout',
        x: 420,
        y: 40,
        w: 320,
        h: 160,
        tone: 'amber',
        title: 'Compare',
        content: '**Thiazides** act on the distal convoluted tubule (NCC) — weaker, but still effective in hypertension. Loops work even at low GFR.',
      }),
    ],
  }),
  page({
    id: 'p-nephron',
    title: 'Nephron',
    folderId: 'f-phys',
    tags: ['physiology', 'renal'],
    content: `# The Nephron

The functional unit of the kidney (~1 million per kidney).

## Segments and transport
| Segment | Key transporter | Diuretic target |
| --- | --- | --- |
| Proximal convoluted tubule | Na⁺/glucose cotransport (SGLT2) | SGLT2 inhibitors |
| Thick ascending limb | NKCC2 | [[Loop Diuretics]] |
| Distal convoluted tubule | Na⁺/Cl⁻ cotransporter (NCC) | Thiazides |
| Collecting duct | ENaC, aldosterone-sensitive | K⁺-sparing (spironolactone) |

## Links
- [[Loop Diuretics]] — NKCC2 blockade
- [[Heart Failure]] — where SGLT2 inhibitors earned a place
- [[Hypertension]] — thiazides are a first-line option
`,
    tiles: [],
  }),
  page({
    id: 'p-htn',
    title: 'Hypertension',
    folderId: 'f-cardio',
    tags: ['cardiology', 'high-yield'],
    content: `# Hypertension

Persistently elevated arterial blood pressure (clinic ≥ 140/90 mmHg).

## Classification
- **Primary (essential)** — ~90%; multifactorial, strongly age- and lifestyle-related
- **Secondary** — renal disease, primary hyperaldosteronism, phaeochromocytoma, renal artery stenosis, drugs (NSAIDs, steroids, OCP)

## Target organ damage
- Heart → LVH, [[Heart Failure]] (especially HFpEF)
- Brain → stroke, vascular dementia
- Kidney → nephrosclerosis, CKD
- Eyes → hypertensive retinopathy

## Management
Lifestyle first: salt restriction, weight loss, exercise, alcohol reduction.
Then **A/C/D**: ACE inhibitor or ARB, calcium channel blocker, thiazide-like diuretic. Add [[Beta Blockers]] if compelling indication (post-MI, angina, HFrEF).
`,
    tiles: [
      tile({
        id: 't-ht-1',
        type: 'checklist',
        x: 40,
        y: 40,
        w: 340,
        h: 210,
        title: 'Secondary causes to screen for',
        items: [
          { id: 'h1', text: 'Young onset or resistant hypertension', done: false },
          { id: 'h2', text: 'Hypokalaemia → hyperaldosteronism', done: false },
          { id: 'h3', text: 'Episodic headache/sweating → phaeochromocytoma', done: false },
          { id: 'h4', text: 'Renal bruit → renal artery stenosis', done: false },
        ],
      }),
    ],
  }),
  page({
    id: 'p-valve',
    title: 'Valvular Heart Disease',
    folderId: 'f-cardio',
    tags: ['cardiology'],
    content: `# Valvular Heart Disease

## Aortic stenosis
- **Systolic ejection murmur**, radiates to carotids
- Triad: angina, syncope, dyspnoea
- Causes: calcific degeneration (elderly), bicuspid valve

## Mitral regurgitation
- **Pansystolic murmur**, radiates to axilla
- Causes: mitral valve prolapse, ischaemic papillary muscle dysfunction, rheumatic

## Mitral stenosis
- **Mid-diastolic rumble** with opening snap
- Almost always rheumatic; → left atrial enlargement → atrial fibrillation

## Links
- [[Cardiac Cycle]] — timing of murmurs
- [[Heart Failure]] — the eventual consequence of untreated valve disease
`,
    tiles: [],
  }),
  page({
    id: 'p-cn',
    title: 'Cranial Nerves',
    folderId: 'f-neuro',
    tags: ['neuroanatomy', 'high-yield'],
    content: `# Cranial Nerves

| # | Nerve | Type | Key function |
| --- | --- | --- | --- |
| I | Olfactory | Sensory | Smell |
| II | Optic | Sensory | Vision |
| III | Oculomotor | Motor | Eye movement, pupil constriction |
| IV | Trochlear | Motor | Superior oblique (SO4) |
| V | Trigeminal | Both | Facial sensation, muscles of mastication |
| VI | Abducens | Motor | Lateral rectus (LR6) |
| VII | Facial | Both | Facial expression, taste (anterior 2/3 tongue) |
| VIII | Vestibulocochlear | Sensory | Hearing, balance |
| IX | Glossopharyngeal | Both | Taste (posterior 1/3), gag reflex |
| X | Vagus | Both | Parasympathetic to viscera, phonation |
| XI | Accessory | Motor | Sternocleidomastoid, trapezius |
| XII | Hypoglossal | Motor | Tongue movement |

> [!tip] Mnemonic
> **Some Say Marry Money But My Brother Says Big Brains Matter More** — Sensory, Motor, or Both.

## Links
- [[Action Potential]] — how these nerves conduct signals
- [[Heart Failure]] — vagal tone and heart rate
`,
    tiles: [
      tile({
        id: 't-cn-1',
        type: 'flashcards',
        x: 40,
        y: 40,
        w: 340,
        h: 260,
        cardIds: ['c-cn-1', 'c-cn-2', 'c-cn-3'],
      }),
      tile({
        id: 't-cn-2',
        type: 'checklist',
        x: 420,
        y: 40,
        w: 340,
        h: 220,
        title: 'Cranial nerve exam order',
        items: [
          { id: 'n1', text: 'I — smell each nostril', done: true },
          { id: 'n2', text: 'II — acuity, fields, fundoscopy', done: true },
          { id: 'n3', text: 'III, IV, VI — eye movements, pupils', done: false },
          { id: 'n4', text: 'V, VII — facial sensation and movement', done: false },
          { id: 'n5', text: 'VIII — whisper test, Rinne/Weber', done: false },
          { id: 'n6', text: 'IX, X, XII — gag, uvula, tongue', done: false },
          { id: 'n7', text: 'XI — shrug and head turn', done: false },
        ],
      }),
    ],
  }),
  page({
    id: 'p-ap',
    title: 'Action Potential',
    folderId: 'f-phys',
    tags: ['physiology'],
    content: `# Action Potential

## Cardiac pacemaker (SA node)
- **Phase 4** — spontaneous depolarisation via funny current (I_f, Na⁺ influx)
- **Phase 0** — Ca²⁺ influx through L-type channels (slow upstroke)
- **Phase 3** — K⁺ efflux repolarises the cell

## Ventricular myocyte
- **Phase 0** — fast Na⁺ influx
- **Phase 1** — transient K⁺ efflux
- **Phase 2** — plateau: Ca²⁺ in balances K⁺ out
- **Phase 3** — K⁺ efflux
- **Phase 4** — resting potential (~ −90 mV)

## Links
- [[Cranial Nerves]] — neurons use the same Na⁺/K⁺ logic
- [[Beta Blockers]] — slow phase 4 in the SA node → ↓ heart rate
- [[Cardiac Cycle]] — electrical events precede mechanical ones
`,
    tiles: [],
  }),
  page({
    id: 'p-b1',
    title: 'Beta-1 Receptors',
    folderId: 'f-pharm',
    tags: ['pharmacology'],
    content: `# Beta-1 Receptors

G_s-coupled adrenergic receptors found mainly in the **heart** (SA node, AV node, myocardium) and **kidney** (juxtaglomerular cells).

## Signalling
Adrenaline/noradrenaline → G_s → adenylyl cyclase → ↑ cAMP → PKA → ↑ Ca²⁺ handling.

## Effects
- ↑ Heart rate (chronotropy)
- ↑ Contractility (inotropy)
- ↑ Conduction velocity (dromotropy)
- ↑ Renin release → [[Renin-Angiotensin-Aldosterone System]]

## Pharmacology
Blocked by [[Beta Blockers]]. Selectivity matters: β₁-selective agents spare β₂ receptors in the airways.
`,
    tiles: [],
  }),
  page({
    id: 'p-ef',
    title: 'Ejection Fraction',
    folderId: 'f-cardio',
    tags: ['cardiology'],
    content: `# Ejection Fraction

$$EF = \\frac{Stroke\\ Volume}{End\\ Diastolic\\ Volume} = \\frac{EDV - ESV}{EDV}$$

- Normal: **≥ 50–55%**
- Measured by echocardiography (Simpson's biplane), cardiac MRI, or MUGA scan.

## Interpretation
- Low EF → systolic dysfunction → [[Heart Failure]] with reduced EF
- Normal EF with symptoms → consider HFpEF (diastolic dysfunction)
- EF is load-dependent: it falls with ↑ afterload ([[Hypertension]]) and rises with vasodilators

## Links
- [[Cardiac Cycle]] — EDV and ESV come from the pressure–volume loop
- [[Frank-Starling Law]] — preload affects stroke volume
`,
    tiles: [],
  }),
  page({
    id: 'p-raas',
    title: 'Renin-Angiotensin-Aldosterone System',
    folderId: 'f-phys',
    tags: ['physiology', 'pharmacology'],
    content: `# Renin-Angiotensin-Aldosterone System (RAAS)

## Cascade
1. **Renin** released by juxtaglomerular cells (↓ renal perfusion, ↓ Na⁺, sympathetic β₁ stimulation)
2. Renin converts angiotensinogen → **angiotensin I**
3. **ACE** (lung endothelium) converts angiotensin I → **angiotensin II**
4. Angiotensin II → AT₁ receptors: vasoconstriction, aldosterone release, ADH release, thirst

## Net effect
↑ Blood pressure and intravascular volume.

## Pharmacology
- ACE inhibitors (ramipril) and ARBs (losartan) — cornerstone of [[Heart Failure]] and [[Hypertension]] therapy
- MRAs (spironolactone) block aldosterone at the [[Nephron]] collecting duct
- β₁ receptors ([[Beta-1 Receptors]]) stimulate renin release — [[Beta Blockers]] suppress it
`,
    tiles: [],
  }),
  page({
    id: 'p-osce',
    title: 'OSCE: Cardiovascular Exam',
    folderId: 'f-clinical',
    tags: ['clinical-skills'],
    content: `# OSCE: Cardiovascular Examination

## Sequence
1. **Wash hands**, introduce, gain consent, expose appropriately
2. **General inspection** — cyanosis, oedema, clubbing, scars, JVP
3. **Palpation** — apex beat, heaves, thrills
4. **Auscultation** — mitral → tricuspid → pulmonary → aortic areas, then carotid
5. **Peripheral** — pulses, blood pressure, ankle oedema

## What to say
- "This patient has signs of [[Heart Failure]] — raised JVP and bilateral pedal oedema."
- "I would like to complete the examination by checking the abdomen for hepatomegaly and listening to the lung bases."

## Links
- [[Heart Failure]] — the classic OSCE station
- [[Valvular Heart Disease]] — murmur descriptions
`,
    tiles: [
      tile({
        id: 't-os-1',
        type: 'checklist',
        x: 40,
        y: 40,
        w: 360,
        h: 260,
        title: 'Marking scheme',
        items: [
          { id: 'o1', text: 'Wash hands & introduce', done: true },
          { id: 'o2', text: 'Inspect from the end of the bed', done: true },
          { id: 'o3', text: 'Measure JVP at 45°', done: false },
          { id: 'o4', text: 'Palpate apex beat', done: false },
          { id: 'o5', text: 'Auscultate all four areas', done: false },
          { id: 'o6', text: 'Thank the patient & summarise', done: false },
        ],
      }),
    ],
  }),
];

const cards: Flashcard[] = [
  card({ id: 'c-hf-1', pageId: 'p-hf', front: 'What ejection fraction defines HFrEF?', back: '**< 40%** — reduced ejection fraction (systolic dysfunction).' }),
  card({ id: 'c-hf-2', pageId: 'p-hf', front: 'Name the four mortality-reducing drug classes in HFrEF.', back: '1. ACE inhibitor / ARB / ARNI\n2. [[Beta Blockers]]\n3. MRA (spironolactone)\n4. SGLT2 inhibitor' }),
  card({ id: 'c-hf-3', pageId: 'p-hf', front: 'Why are diuretics not considered a "pillar" of HFrEF therapy?', back: 'They relieve **congestion symptoms** but do not reduce mortality.' }),
  card({ id: 'c-cy-1', pageId: 'p-cycle', front: 'Which valves close to produce S1?', back: 'Mitral and tricuspid (AV) valves — at the start of systole.' }),
  card({ id: 'c-cy-2', pageId: 'p-cycle', front: 'During which phase does most ventricular filling occur?', back: '**Passive filling** (diastasis) — atrial systole only adds ~20%.' }),
  card({ id: 'c-bb-1', pageId: 'p-bb', front: 'Which beta blockers have a mortality benefit in HFrEF?', back: 'Bisoprolol, carvedilol, metoprolol succinate.' }),
  card({ id: 'c-bb-2', pageId: 'p-bb', front: 'Why avoid non-selective beta blockers in asthma?', back: 'Blockade of **β₂ receptors** in bronchial smooth muscle causes bronchospasm.' }),
  card({ id: 'c-bb-3', pageId: 'p-bb', front: 'When should beta blockers be started in heart failure?', back: 'Only once the patient is **euvolaemic** — starting during congestion can precipitate cardiogenic shock.' }),
  card({ id: 'c-lp-1', pageId: 'p-loop', front: 'What transporter do loop diuretics inhibit, and where?', back: '**NKCC2** (Na⁺/K⁺/2Cl⁻ cotransporter) in the thick ascending limb of the loop of Henle.' }),
  card({ id: 'c-lp-2', pageId: 'p-loop', front: 'Which electrolyte disturbances do loop diuretics cause?', back: 'Hypokalaemia, hypomagnesaemia, hypocalcaemia (and metabolic alkalosis).' }),
  card({ id: 'c-cn-1', pageId: 'p-cn', front: 'Which cranial nerve innervates the superior oblique?', back: '**Trochlear (IV)** — SO4.' }),
  card({ id: 'c-cn-2', pageId: 'p-cn', front: 'Which cranial nerve carries taste from the posterior third of the tongue?', back: '**Glossopharyngeal (IX)**.' }),
  card({ id: 'c-cn-3', pageId: 'p-cn', front: 'Which cranial nerve is tested by shrugging the shoulders?', back: '**Accessory (XI)** — trapezius and sternocleidomastoid.' }),
];

export function createSeedWorkspace(): Workspace {
  return {
    version: 1,
    folders,
    pages,
    cards,
    activePageId: 'p-hf',
    recent: ['p-hf'],
    pinned: ['p-hf', 'p-cn'],
    starred: ['p-hf', 'p-cn'],
    dailyNewLimit: 20,
  };
}

/** A brand-new, empty workspace. */
export function createEmptyWorkspace(): Workspace {
  return {
    version: 1,
    folders: [],
    pages: [],
    cards: [],
    activePageId: null,
    recent: [],
    pinned: [],
    starred: [],
    dailyNewLimit: 20,
  };
}

export { DAY_MS };
